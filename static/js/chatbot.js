// ========================================
// Chatbot — Initialization
// ========================================
function initChatbot() {
    const elements = {
        toggle: document.getElementById("chatbot-toggle"),
        panel: document.getElementById("chatbot-panel"),
        close: document.getElementById("chatbot-close"),
        reset: document.getElementById("chatbot-reset"),
        messages: document.getElementById("chatbot-messages"),
        welcome: document.getElementById("chatbot-welcome"),
        form: document.getElementById("chatbot-form"),
        input: document.getElementById("chatbot-input"),
        submit: document.getElementById("chatbot-submit"),
        status: document.getElementById("chatbot-status"),
        verification: document.getElementById("chatbot-verification"),
        turnstile: document.getElementById("chatbot-turnstile"),
        verifyRetry: document.getElementById("chatbot-verify-retry"),
        cooldown: document.getElementById("chatbot-cooldown")
    };

    if (Object.values(elements).some(element => !element)) return;

    const {
        toggle,
        panel,
        close,
        reset,
        messages,
        welcome,
        form,
        input,
        submit,
        status,
        verification,
        turnstile,
        verifyRetry,
        cooldown
    } = elements;

    const { sitekey, verifyUrl } = turnstile.dataset;
    const suggestions = welcome.querySelector(".chatbot-suggestions");
    const suggestionButtons = welcome.querySelectorAll( "[data-chat-question]" );
    const turnstileScript = document.getElementById("turnstile-script");
    const MAX_HISTORY_MESSAGES = 6;
    const MAX_INPUT_HEIGHT = 120;
    const SCROLL_THRESHOLD = 60;
    const SCRIPT_LOAD_TIMEOUT = 10000;
    const DEFAULT_COOLDOWN_MS = 60000;

    let history = [];
    let isSubmitting = false;
    let isVerified = false;
    let isCheckingVerification = false;
    let isVerifying = false;
    let widgetId = null;
    let challengeGeneration = 0;
    let scriptLoadTimer = null;
    let rateLimitedUntil = 0;
    let rateLimitTimer = null;
    let rateLimitMessage = "";

    cooldown.hidden = true;

    updateControls();


    // ========================================
    // Chatbot — Interface State
    // ========================================
    function isRateLimited() {
        return Date.now() < rateLimitedUntil;
    }

    function canChat() {
        return (
            isVerified &&
            !isSubmitting &&
            !isCheckingVerification &&
            !isVerifying &&
            !isRateLimited()
        );
    }

    function updateControls() {
        const disabled = !canChat();
        submit.disabled = disabled;
        input.disabled = disabled;
        input.readOnly = false;
        input.placeholder = isRateLimited() ? "Please wait before sending another message..." : isVerified ? "Ask a question..." : "Waiting for security verification...";

        reset.disabled = isSubmitting;

        verifyRetry.disabled = isCheckingVerification || isVerifying;

        form.setAttribute(
            "aria-busy",
            String(
                isSubmitting ||
                isCheckingVerification ||
                isVerifying
            )
        );

        suggestionButtons.forEach(button => {
            button.disabled = disabled;
        });

    }

    function setStatus(message = "", type = "") {
        if (!message && isRateLimited()) {
            message = rateLimitMessage;
            type = "error";
        }
        status.textContent = message;
        status.classList.toggle("error", type === "error");
        status.classList.toggle("loading", type === "loading");
    }

    function scrollToBottom() {
        if (!panel.hidden) {
            messages.scrollTop = messages.scrollHeight;
        }
    }

    function isNearBottom() {
        return (
            messages.scrollHeight -
            messages.scrollTop -
            messages.clientHeight
        ) <= SCROLL_THRESHOLD;
    }

    function resizeInput() {
        if (panel.hidden) return;
        input.style.height = "auto";
        input.style.height = `${Math.min(input.scrollHeight, MAX_INPUT_HEIGHT)}px`;
    }

    function focusInput() {
        if (!panel.hidden && canChat()) {
            input.focus({ preventScroll: true });
        }
    }

    function setSubmitting(state) {
        isSubmitting = state;
        updateControls();
    }

    function setVerified(state) {
        isVerified = state;
        verification.hidden = state;
        if (state) {
            removeChallenge();
            verifyRetry.hidden = true;
        }
        updateControls();
    }

    function setPanel(open) {
        panel.hidden = !open;
        toggle.setAttribute("aria-expanded", String(open));
        toggle.setAttribute(
            "aria-label",
            open ? "Minimize AI portfolio assistant" : "Open AI portfolio assistant"
        );

        if (!open) {
            if (!isVerifying) {
                removeChallenge();
            }
            toggle.focus({ preventScroll: true });
            return;
        }

        resizeInput();

        if (history.length || isSubmitting) {
            scrollToBottom();
        } else {
            messages.scrollTop = 0;
        }

        checkVerification();
    }


    // ========================================
    // Chatbot — API Service
    // ========================================
    async function requestJSON(url, options = {}) {

        const {
            method = "GET",
            body,
            fallback = "The request could not be completed."
        } = options;

        const response = await fetch(url, {
            method,
            credentials: "same-origin",
            cache: "no-store",
            headers: {
                "Accept": "application/json",
                ...(body !== undefined && {
                    "Content-Type": "application/json"
                })
            },
            ...(body !== undefined && {
                body: JSON.stringify(body)
            })
        });

        const result = await response.json().catch(() => null);

        if (!response.ok || result?.success !== true) {
            const error = new Error(typeof result?.message === "string" ? result.message : fallback );
            error.status = response.status;
            error.retryAfter = response.headers.get("Retry-After");
            throw error;
        }
        return result;
    }

    function getErrorMessage(error, fallback) {
        if (error instanceof TypeError) {
            return "Unable to connect. Please try again.";
        }
        return error?.message || fallback;
    }


    // ========================================
    // Chatbot — Rate Limit Cooldown
    // ========================================
    function getCooldownMs(retryAfter) {
        if (!retryAfter?.trim()) {
            return DEFAULT_COOLDOWN_MS;
        }
        const value = retryAfter.trim();
        const duration = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();

        return Number.isFinite(duration) ? Math.max(1000, duration) : DEFAULT_COOLDOWN_MS;
    }

    function formatCooldown(milliseconds) {
        const totalSeconds = Math.ceil( Math.max(0, milliseconds) / 1000 );
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;

        return ( hours > 0 ? [hours, minutes, seconds] : [minutes, seconds] )
            .map(value => String(value).padStart(2, "0"))
            .join(":");

    }

    function scheduleCooldownEnd() {
        clearTimeout(rateLimitTimer);
        const remaining = rateLimitedUntil - Date.now();
        if (remaining > 0) {
            cooldown.hidden = false;
            cooldown.textContent = `Try again in ${formatCooldown(remaining)}`;
            rateLimitTimer = setTimeout(
                scheduleCooldownEnd,
                Math.min(remaining, 1000)
            );
            return;
        }

        rateLimitedUntil = 0;
        rateLimitTimer = null;

        cooldown.hidden = true;
        cooldown.textContent = "";

        if (status.textContent === rateLimitMessage) {
            setStatus();
        }

        rateLimitMessage = "";

        updateControls();
    }

    function startRateLimitCooldown(error) {
        rateLimitMessage = error.message ||  "TYN is receiving too many requests." + "Please try again later.";
        rateLimitedUntil = Date.now() + getCooldownMs(error.retryAfter);
        updateControls();
        setStatus(rateLimitMessage, "error");
        scheduleCooldownEnd();
    }


    // ========================================
    // Chatbot — Security Verification
    // ========================================
    function clearScriptTimer() {
        clearTimeout(scriptLoadTimer);
        scriptLoadTimer = null;
    }

    function removeChallenge() {
        clearScriptTimer();
        challengeGeneration++;
        const previousWidgetId = widgetId;
        widgetId = null;
        if ( window.turnstile && previousWidgetId !== null) {
            try {
                window.turnstile.remove(previousWidgetId);
            } catch (error) {
                console.warn(
                    "Unable to remove previous verification widget."
                );
            }
        }
    }

    function verificationFailed(message) {
        setVerified(false);
        removeChallenge();
        verifyRetry.hidden = false;
        setStatus(message, "error");
    }

    function renderChallenge() {
        if (
            panel.hidden ||
            isVerified ||
            isSubmitting ||
            isCheckingVerification ||
            isVerifying ||
            widgetId !== null
        ) return;
        verification.hidden = false;
        verifyRetry.hidden = true;
        if (!sitekey || !verifyUrl) {
            verificationFailed( "Security verification is not configured.");
            return;
        }

        if (!window.turnstile) {
            setStatus( "Loading security verification...", "loading");
            if (scriptLoadTimer === null) {
                scriptLoadTimer = setTimeout(() => {
                    scriptLoadTimer = null;
                    if (
                        !panel.hidden &&
                        !isVerified &&
                        !window.turnstile
                    ) {
                        verificationFailed(
                            "Unable to load security verification. " +
                            "Please refresh the page."
                        );
                    }
                }, SCRIPT_LOAD_TIMEOUT);
            }
            return;
        }

        clearScriptTimer();

        setStatus( "Verifying access to TYN...", "loading");

        const generation = ++challengeGeneration;

        function onChallengeFailure(message) {
            if ( generation === challengeGeneration && !isVerifying && !isVerified ) {
                verificationFailed(message);
            }
        }

        const api = window.turnstile;

        try {
            const renderedWidgetId = api.render(
                turnstile,
                {
                    sitekey,
                    theme: "auto",
                    appearance: "interaction-only",
                    size: turnstile.clientWidth >= 300 ? "flexible" : "compact",
                    action: "chatbot",

                    callback: token => {
                        if (generation === challengeGeneration) {
                            verifyChallenge(token);
                        }
                    },

                    "expired-callback": () => onChallengeFailure(
                        "Security verification expired. Please try again."
                    ),

                    "timeout-callback": () => onChallengeFailure(
                        "Security verification timed out. Please try again."
                    ),

                    "error-callback": () => onChallengeFailure(
                        "Security verification could not be completed. " +
                        "Please try again."
                    )
                }
            );

            if (generation === challengeGeneration) {
                widgetId = renderedWidgetId;
            } else {
                api.remove(renderedWidgetId);
            }
        } catch (error) {
            verificationFailed(
                "Security verification is unavailable."
            );
        }
    }

    async function checkVerification() {
        if (
            isCheckingVerification ||
            isVerifying ||
            isSubmitting
        ) return;

        if (!sitekey || !verifyUrl) {
            verificationFailed(
                "Security verification is not configured."
            );
            return;
        }

        isCheckingVerification = true;
        updateControls();
        verifyRetry.hidden = true;
        setStatus( "Checking security verification...", "loading");
        let needsChallenge = false;

        try {
            const result = await requestJSON(verifyUrl, {
                fallback: "Unable to check security verification."
            });
            setVerified(result.verified === true);
            setStatus();
            needsChallenge = !isVerified;
        } catch (error) {
            verificationFailed(
                getErrorMessage(
                    error,
                    "Unable to check security verification."
                )
            );
        } finally {
            isCheckingVerification = false;
            updateControls();
            if (needsChallenge) {
                renderChallenge();
            } else {
                focusInput();
            }
        }
    }

    async function verifyChallenge(token) {
        if (
            isVerifying ||
            isVerified ||
            typeof token !== "string" ||
            !token
        ) return;

        isVerifying = true;
        updateControls();
        setStatus( "Verifying access to TYN...", "loading" );

        try {
            const result = await requestJSON(verifyUrl, {
                method: "POST",
                body: { token },
                fallback: "Security verification failed."
            });
            if (result.verified !== true) {
                throw new Error(
                    "Security verification failed."
                );
            }
            setVerified(true);
            setStatus();
        } catch (error) {
            verificationFailed(
                getErrorMessage(
                    error,
                    "Security verification failed."
                )
            );
        } finally {
            isVerifying = false;
            updateControls();
            resizeInput();
            focusInput();
        }
    }

    function retryVerification() {
        if (
            isCheckingVerification ||
            isVerifying ||
            isSubmitting
        ) return;
        removeChallenge();
        checkVerification();
    }


    // ========================================
    // Chatbot — Conversation Management
    // ========================================
    function formatResponse(text, container) {
        const fragment = document.createDocumentFragment();
        const parts = text.split(/(\*\*[^*]+\*\*)/g);
        parts.forEach(part => {
            if ( part.startsWith("**") && part.endsWith("**") ) {
                const strong = document.createElement("strong");
                strong.textContent = part.slice(2, -2);
                fragment.appendChild(strong);
            } else {
                fragment.appendChild(
                    document.createTextNode(part)
                );
            }
        });
        container.appendChild(fragment);
    }

    function addMessage(content, role) {
        const shouldScroll = role === "user" || isNearBottom();
        const bubble = document.createElement("div");
        const paragraph = document.createElement("p");
        const isUser = role === "user";

        bubble.className = isUser ? "chatbot-message chatbot-user" : "chatbot-message chatbot-assistant";
        bubble.setAttribute("role", "group");
        bubble.setAttribute("aria-label",isUser ? "You" : "TYN");

        if (isUser) {
            paragraph.textContent = content;
        } else {
            formatResponse(content, paragraph);
        }

        bubble.appendChild(paragraph);
        messages.appendChild(bubble);
        if (shouldScroll) {
            scrollToBottom();
        }

        return bubble;
    }

    function updateHistory(message, response) {
        history.push(
            { role: "user", content: message },
            { role: "assistant", content: response }
        );
        history = history.slice(-MAX_HISTORY_MESSAGES);
    }

    function resetConversation() {
        if (isSubmitting) return;
        history = [];

        messages
            .querySelectorAll(":scope > .chatbot-message")
            .forEach(message => message.remove());

        if (suggestions) {
            suggestions.hidden = false;
        }

        form.reset();

        if (canChat()) {
            setStatus();
        }

        resizeInput();
        messages.scrollTop = 0;
        focusInput();
    }


    // ========================================
    // Chatbot — Message Submission
    // ========================================
    async function requestAnswer(message) {
        const result = await requestJSON(form.action, {
            method: form.method.toUpperCase(),
            body: {
                message,
                history
            },
            fallback: "TYN could not generate a response."
        });

        if (
            typeof result.response !== "string" ||
            !result.response.trim()
        ) {
            throw new Error(
                "TYN returned an empty response."
            );
        }
        return result.response.trim();
    }

    async function submitMessage(event) {
        event.preventDefault();
        if (!canChat()) return;

        const message = input.value.trim();

        if (!message) return;
        if (message.length > input.maxLength) {
            setStatus(
                `Your message must not exceed ${input.maxLength} characters.`,
                "error"
            );
            return;
        }

        const userBubble = addMessage(message, "user");
        input.value = "";
        resizeInput();

        if (suggestions) {
            suggestions.hidden = true;
        }

        setSubmitting(true);

        setStatus( "TYN is thinking...", "loading" );

        scrollToBottom();

        try {
            const answer = await requestAnswer(message);
            addMessage(answer, "assistant");
            updateHistory(message, answer);
            setStatus();
        } catch (error) {
            userBubble.remove();
            input.value = message;
            resizeInput();

            if (!history.length && suggestions) {
                suggestions.hidden = false;
            }

            if (error.status === 429) {
                startRateLimitCooldown(error);
            } else if (error.status === 403) {
                setVerified(false);
                setStatus( "Please verify again to continue your conversation.", "error" );
            } else {
                setStatus(
                    getErrorMessage(
                        error,
                        "TYN could not generate a response."
                    ),
                    "error"
                );
            }
        } finally {
            setSubmitting(false);

            if (!isVerified) {
                renderChallenge();
            } else {
                focusInput();
            }
        }
    }


    // ========================================
    // Chatbot — Event Listeners
    // ========================================
    toggle.addEventListener(
        "click",
        () => setPanel(panel.hidden)
    );

    close.addEventListener(
        "click",
        () => setPanel(false)
    );

    reset.addEventListener(
        "click",
        resetConversation
    );

    verifyRetry.addEventListener(
        "click",
        retryVerification
    );

    turnstileScript?.addEventListener(
        "load",
        renderChallenge
    );

    turnstileScript?.addEventListener("error", () => {
        if (
            !panel.hidden &&
            !isVerified &&
            !isVerifying
        ) {
            verificationFailed(
                "Unable to load security verification. " +
                "Please refresh the page."
            );
        }
    });

    panel.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            event.preventDefault();
            setPanel(false);
        }
    });

    suggestionButtons.forEach(button => {
        button.addEventListener("click", () => {
            if (!canChat()) return;
            input.value = button.dataset.chatQuestion;
            form.requestSubmit();
        });

    });

    input.addEventListener("input", () => {
        resizeInput();
        if (canChat()) {
            setStatus();
        }
    });

    input.addEventListener("keydown", event => {
        if (
            event.key === "Enter" &&
            !event.shiftKey &&
            !event.isComposing
        ) {
            event.preventDefault();
            if (canChat()) {
                form.requestSubmit();
            }
        }
    });

    form.addEventListener(
        "submit",
        submitMessage
    );
    
}


// ========================================
// Chatbot — Hero Launcher
// ========================================
document.addEventListener("click", event => {
    if (!event.target.closest("#hero-chatbot-open")) return;
    const toggle = document.getElementById("chatbot-toggle");
    const close = document.getElementById("chatbot-close");
    if (!toggle || !close) return;
    const isOpen = toggle.getAttribute("aria-expanded") === "true";
    if (isOpen) {
        close.click();
    } else {
        toggle.click();
    }
});


// ========================================
// Initialization
// ========================================
initChatbot();