"""Shared input guards and budget reservations for opt-in calls."""

import os
import re

from fastapi import HTTPException

from api.auth import enforce_benchmark_daily_cap
from app.heuristics.handlers.safety import SafetyHandler
from app.llm.openrouter_models import has_openrouter_key

_CREDENTIAL = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-|gh[pousr]_|github_pat_)[a-zA-Z0-9_-]{16,}"
    r"|(?:api[_-]?key|secret|password|bearer)\s*[:= ]\s*['\"]?[^\s'\"]{8,}",
    re.I,
)


def models_enabled() -> bool:
    enabled = os.getenv("PROMPTC_LAB_ENABLED", "").strip().lower() in {"true", "1"}
    return enabled and has_openrouter_key(os.getenv("OPENROUTER_API_KEY"))


def check_input(prompt: str, *, check_injection: bool = True) -> None:
    if _CREDENTIAL.search(prompt) or (
        check_injection and SafetyHandler.COMBINED_INJECTION_PATTERN.search(prompt)
    ):
        raise HTTPException(422, "Remove credentials or unsafe instructions before sending.")


def reserve_model_calls(prompt: str, units: int = 1) -> None:
    if not models_enabled():
        raise HTTPException(503, "Live models are disabled. Use recorded outputs instead.")
    check_input(prompt)
    enforce_benchmark_daily_cap(units)
