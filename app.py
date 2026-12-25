import json
import os
import smtplib
import ssl
import requests
import time

from werkzeug.middleware.proxy_fix import ProxyFix
from datetime import date
from pathlib import Path
from email.message import EmailMessage

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request, session
from jinja2 import TemplateError
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address

from email_validator import (
    validate_email,
    EmailSyntaxError,
    EmailUndeliverableError
)

from groq import (
    APIError,
    APIConnectionError,
    APITimeoutError,
    RateLimitError
)

from services.ai_service import (
    get_ai_response,
    MAX_MESSAGE_LENGTH,
    MAX_HISTORY_MESSAGES
)



# ========================================
# Application Configuration
# ========================================

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"

load_dotenv(BASE_DIR / ".env")

app = Flask(__name__)

APP_ENV = os.getenv(
    "APP_ENV", "production"
).strip().lower()

if APP_ENV not in ("development", "production"):
    raise RuntimeError("Invalid application environment.")

IS_PRODUCTION = APP_ENV == "production"

if IS_PRODUCTION and os.getenv("VERCEL") == "1":
    app.wsgi_app = ProxyFix(
        app.wsgi_app,
        x_for=1,
        x_proto=1
    )

app.config.from_mapping(

    # Application configuration
    DEBUG= not IS_PRODUCTION,
    MAX_CONTENT_LENGTH=32 * 1024,

    # Email configuration
    MAIL_SERVER=os.getenv("MAIL_SERVER", "smtp.gmail.com"),
    MAIL_PORT=os.getenv("MAIL_PORT", "587"),
    MAIL_USERNAME=os.getenv("MAIL_USERNAME"),
    MAIL_PASSWORD=os.getenv("MAIL_PASSWORD"),
    MAIL_RECIPIENT=os.getenv("MAIL_RECIPIENT"),
    MAIL_CC=os.getenv("MAIL_CC"),
    MAIL_CC_SUBMITTER=(
        os.getenv("MAIL_CC_SUBMITTER", "false").lower() == "true"
    ),

    # Chatbot configuration
    CHATBOT_ENABLED=(
        os.getenv("CHATBOT_ENABLED", "false").lower() == "true"
    ),

    # Rate limiting configuration
    RATELIMIT_STORAGE_URI=os.getenv("RATELIMIT_STORAGE_URI", "memory://"),
    CONTACT_RATE_LIMIT=os.getenv("CONTACT_RATE_LIMIT", "3 per minute; 10 per hour"),
    CONTACT_DAILY_LIMIT=os.getenv("CONTACT_DAILY_LIMIT", "30 per day"),
    CHAT_RATE_LIMIT=os.getenv("CHAT_RATE_LIMIT", "4 per minute; 12 per hour"),
    CHAT_DAILY_LIMIT=os.getenv("CHAT_DAILY_LIMIT", "50 per day"),

    # Turnstile configuration
    TURNSTILE_SITE_KEY=os.getenv("TURNSTILE_SITE_KEY"),
    TURNSTILE_SECRET_KEY=os.getenv("TURNSTILE_SECRET_KEY"),
    TURNSTILE_HOSTNAME=os.getenv("TURNSTILE_HOSTNAME"),

    # Session configuration
    SECRET_KEY=os.getenv("SECRET_KEY"),
    SESSION_COOKIE_NAME="tyn_session",
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SECURE=IS_PRODUCTION,
    SESSION_COOKIE_SAMESITE="Lax",

    # Chatbot verification
    CHAT_VERIFICATION_DURATION=int( os.getenv("CHAT_VERIFICATION_DURATION", "1800")),
)


# ========================================
# Production Configuration Validation
# ========================================
if IS_PRODUCTION:
    required_config = (
        "SECRET_KEY",
        "MAIL_USERNAME",
        "MAIL_PASSWORD",
        "MAIL_RECIPIENT",
        "MAIL_CC",
        "TURNSTILE_SITE_KEY",
        "TURNSTILE_SECRET_KEY",
        "TURNSTILE_HOSTNAME"
    )

    missing_config = [
        key for key in required_config
        if not app.config.get(key)
    ]

    if app.config["CHATBOT_ENABLED"] and not os.getenv("GROQ_API_KEY"):
        missing_config.append("GROQ_API_KEY")

    if missing_config:
        raise RuntimeError(
            "Missing production configuration: "
            + ", ".join(missing_config)
        )

    if len(app.config["SECRET_KEY"]) < 32:
        raise RuntimeError(
            "Production requires a strong secret key."
        )

# ========================================
# Rate Limiting
# ========================================

storage_uri = app.config["RATELIMIT_STORAGE_URI"]

if IS_PRODUCTION and not storage_uri.startswith("rediss://"):
    raise RuntimeError(
        "Production requires TLS-enabled Redis "
        "for rate limit storage."
    )

limiter = Limiter(
    key_func=get_remote_address,
    app=app,
    storage_uri=storage_uri,
    storage_options=(
        {
            "socket_connect_timeout": 5,
            "socket_timeout": 5
        }
        if storage_uri.startswith(("redis://", "rediss://"))
        else {}
    ),
    strategy="moving-window",
    default_limits=[],
    headers_enabled=True,
    swallow_errors=False,
    in_memory_fallback_enabled=False,
    key_prefix=f"tyn:{APP_ENV}"
)

# ========================================
# Application Utilities
# ========================================

def load_data(filename):
    with (DATA_DIR / filename).open(encoding="utf-8") as file:
        return json.load(file)


def error_response(message, status=400, **details):
    return jsonify(
        success=False,
        message=message,
        **details
    ), status


# ========================================
# Turnstile Verification
# ========================================
def verify_turnstile(token, action="contact"):
    if (
        not isinstance(token, str)
        or not token
        or len(token) > 2048
    ):
        return False
    response = requests.post(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        data={
            "secret": app.config["TURNSTILE_SECRET_KEY"],
            "response": token
        },
        timeout=5
    )
    response.raise_for_status()
    result = response.json()
    return (
        isinstance(result, dict)
        and result.get("success") is True
        and result.get("hostname") == app.config["TURNSTILE_HOSTNAME"]
        and result.get("action") == action
    )


# ========================================
# Chatbot — Verified Session
# ========================================
def is_chat_verified():
    expires_at = session.get(
        "chat_verified_until", 0
    )
    return (
        isinstance(expires_at, int)
        and expires_at > int(time.time())
    )



# ========================================
# Contact Form Validation
# ========================================
def is_spam_submission(form):

    return any(
        value.strip()
        for value in form.getlist("website")
    )

def validate_text(value, label, max_length, required_message, single_line=False):
    if not value:
        return required_message

    if len(value) > max_length:
        return (
            f"Your {label} must not exceed "
            f"{max_length:,} characters."
        )

    if single_line and ("\r" in value or "\n" in value):
        return f"Your {label} must be on a single line."

    return None


def validate_contact(form):
    fields = {
        field: form.get(field, "").strip()
        for field in ("name", "email", "subject", "message")
    }
    errors = {}

    # Validate text fields
    rules = {
        "name": {
            "label": "name",
            "max_length": 100,
            "required_message": "Please enter your name.",
            "single_line": True
        },
        "subject": {
            "label": "subject",
            "max_length": 150,
            "required_message": "Please enter a subject for your message.",
            "single_line": True
        },
        "message": {
            "label": "message",
            "max_length": 3000,
            "required_message": "Please enter your message."
        }
    }

    for field, rule in rules.items():
        error = validate_text(fields[field], **rule)
        if error:
            errors[field] = error

    # Validate email address
    email = fields["email"]
    if not email:
        errors["email"] = "Please enter your email address."
    elif len(email) > 254:
        errors["email"] = (
            "Your email address must not exceed 254 characters."
        )
    else:
        try:
            fields["email"] = validate_email(
                email,
                check_deliverability=True,
                timeout=5
            ).normalized
        except EmailSyntaxError:
            errors["email"] = (
                "Please enter a valid email address "
                "(e.g. name@gmail.com)."
            )
        except EmailUndeliverableError:
            errors["email"] = (
                "This email domain could not be verified. "
                "Please check your email address "
                "or use a different one."
            )

    return fields, errors


# ========================================
# Email Service
# ========================================
def validate_mail_config():
    required = (
        "MAIL_USERNAME",
        "MAIL_PASSWORD",
        "MAIL_RECIPIENT",
        "MAIL_CC"
    )

    missing = [
        key for key in required
        if not app.config.get(key)
    ]

    if missing:
        app.logger.error(
            "Missing email configuration: %s",
            ", ".join(missing)
        )

        raise ValueError("Email configuration is incomplete.")


def send_email(name, email, subject, message):
    validate_mail_config()
    config = app.config

    # Prepare recipients
    send_to_submitter = (
        not IS_PRODUCTION
        and app.debug
        and config["MAIL_CC_SUBMITTER"]
    )

    recipient = (
        email if send_to_submitter
        else config["MAIL_RECIPIENT"]
    )

    reply_to = (
        ", ".join(dict.fromkeys([
            config["MAIL_CC"],
            config["MAIL_USERNAME"]
        ]))
        if send_to_submitter
        else email
    )

    # Construct email
    mail = EmailMessage()

    mail["From"] = config["MAIL_USERNAME"]
    mail["To"] = recipient
    mail["Reply-To"] = reply_to
    mail["Subject"] = f"PORTFOLIO INQUIRY: {subject}"

    cc = config["MAIL_CC"]

    if cc.lower() != recipient.lower():
        mail["Cc"] = cc

    # Render email templates
    email_data = {
        "name": name,
        "email": email,
        "subject": subject,
        "message": message
    }

    mail.set_content(
        render_template("emails/contact.txt", **email_data)
    )

    mail.add_alternative(
        render_template("emails/contact.html", **email_data),
        subtype="html"
    )

    # SMTP delivery
    with smtplib.SMTP( config["MAIL_SERVER"], int(config["MAIL_PORT"]),timeout=15) as server:
        server.starttls(context=ssl.create_default_context())

        server.login(
            config["MAIL_USERNAME"],
            config["MAIL_PASSWORD"]
        )

        refused = server.send_message(mail)

        if recipient in refused:
            raise smtplib.SMTPRecipientsRefused(refused)

        if refused:
            app.logger.warning("A CC recipient was refused.")


# ========================================
# Application Routes
# ========================================
@app.get("/")
def index():
    return render_template(
        "index.html",
        skills=load_data("skills.json"),
        projects=load_data("projects.json"),
        current_year=date.today().year
    )


@app.post("/contact")
@limiter.limit(app.config["CONTACT_RATE_LIMIT"])
@limiter.limit( app.config["CONTACT_DAILY_LIMIT"], key_func=lambda: "contact-global" )
def contact():
     # Spam protection
    if is_spam_submission(request.form):
        app.logger.info(
            "Contact submission blocked by spam protection."
        )
        return error_response(
            "Your submission could not be processed.",
            status=400
        )
    
    # Turnstile verification
    token = request.form.get(
        "cf-turnstile-response", ""
    ).strip()

    try:
        if not verify_turnstile(token):
            return error_response(
                "Security verification failed. "
                "Please complete the verification and try again.",
                status=400
            )
    except (requests.RequestException, ValueError) as error:
        app.logger.warning(
            "Turnstile verification failed: %s",
            type(error).__name__
        )
        return error_response(
            "Security verification is temporarily unavailable. "
            "Please try again later.",
            status=503
        )

    # Validate contact fields
    fields, errors = validate_contact(request.form)
    if errors:
        return error_response(
            "Please correct the highlighted fields.",
            status=400,
            errors=errors
        )
    try:
        send_email(**fields)
    except (smtplib.SMTPException, OSError, ValueError, TemplateError) as error:

        app.logger.error(
            "Contact delivery failed: %s",
            type(error).__name__
        )

        return error_response(
            "Your message could not be sent at this time. "
            "Please try again later or contact me directly by email.",
            status=500
        )

    return jsonify(
        success=True,
        message="Thank you! Your message has been sent successfully."
    )


@app.get("/chat/verify")
@limiter.limit("30 per minute")
def chat_verification_status():

    response = jsonify(
        success=True,
        verified=is_chat_verified()
    )

    response.headers["Cache-Control"] = "no-store"

    return response


@app.post("/chat/verify")
@limiter.limit("6 per minute; 30 per hour")
def chat_verify():

    # Check chatbot availability
    if not app.config["CHATBOT_ENABLED"]:
        return error_response(
            "The AI assistant is temporarily unavailable.",
            status=503
        )

    # Validate request format
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return error_response(
            "Invalid verification request.",
            status=400
        )
    token = data.get("token", "")

    # Verify Cloudflare challenge
    try:
        if not verify_turnstile(token, action="chatbot"):
            return error_response(
                "Security verification failed. "
                "Please try again.",
                status=400
            )
    except (requests.RequestException, ValueError) as error:
        app.logger.warning(
            "Chatbot verification failed: %s",
            type(error).__name__
        )
        return error_response(
            "Security verification is temporarily unavailable.",
            status=503
        )
    
    # Grant temporary verified access
    session["chat_verified_until"] = (
        int(time.time())
        + app.config["CHAT_VERIFICATION_DURATION"]
    )
    response = jsonify(
        success=True,
        verified=True,
        message="Security verification successful."
    )
    response.headers["Cache-Control"] = "no-store"
    return response


@app.post("/chat")
@limiter.limit(app.config["CHAT_RATE_LIMIT"])
@limiter.limit(
    app.config["CHAT_DAILY_LIMIT"],
    key_func=lambda: "chat-global",
    exempt_when=lambda: not is_chat_verified()
)
def chat():
    # Check chatbot availability
    if not app.config["CHATBOT_ENABLED"]:
        return error_response(
            "The AI assistant is temporarily unavailable.",
            status=503
        )

    # Check security verification
    if not is_chat_verified():
        return error_response(
            "Please complete security verification to use TYN.",
            status=403
        )

    # Validate request format
    if not request.is_json:
        return error_response(
            "The request must use JSON format.",
            status=415
        )

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return error_response("Invalid request format.")

    # Validate message
    message = data.get("message", "")
    if not isinstance(message, str):
        return error_response("Invalid message format.")

    message = message.strip()

    if not message:
        return error_response("Please enter your message.")

    if len(message) > MAX_MESSAGE_LENGTH:
        return error_response(
            f"Your message must not exceed "
            f"{MAX_MESSAGE_LENGTH:,} characters."
        )

    # Validate conversation history
    history = data.get("history", [])
    if ( not isinstance(history, list) or len(history) > MAX_HISTORY_MESSAGES ):
        return error_response("Invalid conversation history.")

    for item in history:
        if (
            not isinstance(item, dict)
            or item.get("role") not in ("user", "assistant")
            or not isinstance(item.get("content"), str)
        ):
            return error_response("Invalid conversation history.")

    # Generate AI response
    try:
        answer = get_ai_response(message, history)
    except RateLimitError as error:
        retry_after = error.response.headers.get(
            "Retry-After", "60"
        )
        response = jsonify(
            success=False,
            message="TYN has reached its usage limit."
        )
        response.headers["Retry-After"] = retry_after
        return response, 429
    except APITimeoutError:
        return error_response(
            "TYN is taking longer than expected to respond. "
            "Please try again.",
            status=504
        )
    except APIConnectionError:
        return error_response(
            "Unable to connect to TYN. Please try again shortly.",
            status=503
        )
    except (APIError, OSError, ValueError, RuntimeError) as error:
        app.logger.error(
            "AI response failed: %s",
            type(error).__name__
        )
        return error_response(
            "TYN could not generate a response at this time. "
            "Please try again later.",
            status=500
        )
    
    return jsonify(
        success=True,
        response=answer
    )


# ========================================
# Application Error Handling
# ========================================
@app.errorhandler(413)
def request_too_large(error):
    return error_response(
        "Your submission exceeds the allowed size. "
        "Please shorten your message and try again.",
        status=413
    )

@app.errorhandler(429)
def rate_limit_exceeded(error):
    if request.path == "/contact":
        message = (
            "You have reached the contact form submission limit. "
            "Please wait before trying again."
        )
    elif request.path == "/chat":
        message = (
            "TYN is receiving too many requests. "
        )
    else:
        message = (
            "TYN is receiving too many requests."
        )
    return jsonify(
        success=False,
        message=message
    ), 429


# ========================================
# Security Headers
# ========================================
@app.after_request
def apply_security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = (
        "strict-origin-when-cross-origin"
    )
    response.headers["Permissions-Policy"] = (
        "camera=(), "
        "microphone=(), "
        "geolocation=()"
    )

    # Content Security Policy
    csp = (
        "default-src 'self'; "
        "script-src 'self' https://challenges.cloudflare.com; "
        "style-src 'self' 'unsafe-inline' "
        "https://fonts.googleapis.com https://cdn.jsdelivr.net; "
        "font-src 'self' "
        "https://fonts.gstatic.com https://cdn.jsdelivr.net; "
        "img-src 'self' data:; "
        "connect-src 'self'; "
        "frame-src https://challenges.cloudflare.com; "
        "object-src 'none'; "
        "base-uri 'self'; "
        "form-action 'self'; "
        "frame-ancestors 'none';"
    )
    if IS_PRODUCTION:
        response.headers["Content-Security-Policy"] = csp
    else:
        response.headers["Content-Security-Policy-Report-Only"] = csp

    # HTTPS protection
    if IS_PRODUCTION and request.is_secure:
        response.headers["Strict-Transport-Security"] = (
            "max-age=31536000"
        )
    return response


# ========================================
# Application Entry Point
# ========================================
if __name__ == "__main__":
    if IS_PRODUCTION:
        raise RuntimeError(
            "Use a production WSGI server."
        )
    app.run(debug=True)