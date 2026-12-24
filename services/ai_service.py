import json
import os

from functools import lru_cache
from pathlib import Path

from groq import Groq


# ========================================
# AI Configuration
# ========================================

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
PROMPT_DIR = BASE_DIR / "prompts"

MAX_MESSAGE_LENGTH = 1000
MAX_HISTORY_MESSAGES = 6
MAX_HISTORY_RESPONSE_LENGTH = 1600
MAX_RESPONSE_TOKENS = 768


# ========================================
# Portfolio Knowledge
# ========================================
def load_json(filename):
    with (DATA_DIR / filename).open(encoding="utf-8") as file:
        return json.load(file)


def select_fields(data, fields):
    return {
        field: data[field]
        for field in fields
        if field in data
    }


def get_public_profile():

    profile = load_json("profile.json")
    details = select_fields(profile, (
        "name",
        "brand",
        "professional_title",
        "career_focus",
        "summary",
        "professional_traits",
        "opportunities"
    ))

    details["education"] = select_fields(
        profile.get("education", {}),
        ("degree", "achievements")
    )

    details["experience"] = [
        select_fields(item, (
            "position",
            "company",
            "client",
            "period",
            "summary",
            "technologies"
        ))
        for item in profile.get("experience", [])
    ]

    details["contact"] = select_fields(
        profile.get("contact", {}),
        ("preferred_method", "section")
    )

    return details


def get_public_skills():
    groups = load_json("skills.json")

    if isinstance(groups, dict):
        groups = groups.get("categories", groups.get("skills", []))
    public_skills = []
    for group in groups:
        category = (
            group.get("category")
            or group.get("title")
            or group.get("name")
            or "Skills"
        )
        items = (
            group.get("skills")
            or group.get("technologies")
            or group.get("items")
            or []
        )
        names = []
        for item in items:
            if isinstance(item, str):
                names.append(item)
            elif isinstance(item, dict):
                name = item.get("name") or item.get("title")
                if name:
                    names.append(name)
        if names:
            public_skills.append({
                "category": category,
                "skills": names
            })

    return public_skills


def get_public_projects():
    projects = load_json("projects.json")
    allowed_fields = (
        "title",
        "category",
        "type",
        "year",
        "scope",
        "achievement",
        "project_team",
        "description",
        "technologies",
        "confidential"
    )
    public_projects = []
    for project in projects:
        details = select_fields(project, allowed_fields)
        if project.get("confidential") is False:
            details.update(
                select_fields(
                    project,
                    ("overview", "contributions")
                )
            )
        public_projects.append(details)

    return public_projects


def load_portfolio_context():
    return {
        "profile": get_public_profile(),
        "skills": get_public_skills(),
        "projects": get_public_projects()
    }


@lru_cache(maxsize=1)
def load_system_prompt():
    prompt = (
        PROMPT_DIR / "portfolio_assistant.txt"
    ).read_text(encoding="utf-8").strip()
    context = json.dumps(
        load_portfolio_context(),
        ensure_ascii=False,
        separators=(",", ":")
    )

    return f"{prompt}\n\n# PORTFOLIO CONTEXT\n{context}"


# ========================================
# Conversation History
# ========================================

def prepare_history(history=None):
    if history is None:
        return []
    if not isinstance(history, list):
        raise ValueError("Invalid conversation history.")
    messages = []
    for item in history[-MAX_HISTORY_MESSAGES:]:
        if not isinstance(item, dict):
            continue
        role = item.get("role")

        content = item.get("content")

        if role not in ("user", "assistant"):
            continue

        if not isinstance(content, str):
            continue

        content = content.strip()

        if not content:
            continue

        limit = (
            MAX_MESSAGE_LENGTH
            if role == "user"
            else MAX_HISTORY_RESPONSE_LENGTH
        )

        messages.append({
            "role": role,
            "content": content[:limit]
        })

    return messages


# ========================================
# AI Response Service
# ========================================
def get_ai_response(message, history=None):

    if not isinstance(message, str):
        raise ValueError("Invalid message.")
    
    message = message.strip()
    
    if not message:
        raise ValueError("Please enter your message.")
    
    if len(message) > MAX_MESSAGE_LENGTH:
        raise ValueError(
            f"Your message must not exceed "
            f"{MAX_MESSAGE_LENGTH:,} characters."
        )
    api_key = os.getenv("GROQ_API_KEY")

    if not api_key:
        raise RuntimeError("AI configuration is incomplete.")

    messages = [
        {
            "role": "system",
            "content": load_system_prompt()
        },
        *prepare_history(history),
        {
            "role": "user",
            "content": message
        }
    ]

    with Groq(
        api_key=api_key,
        timeout=20.0,
        max_retries=0
    ) as client:
        response = client.chat.completions.create(
            model=os.getenv("AI_MODEL", "openai/gpt-oss-20b"),
            messages=messages,
            reasoning_effort="low",
            max_completion_tokens=MAX_RESPONSE_TOKENS
        )

    answer = response.choices[0].message.content

    if not answer or not answer.strip():
        raise RuntimeError("The AI returned an empty response.")

    return answer.strip()