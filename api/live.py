"""Shared input guards and budget reservations for opt-in calls."""

import re

from fastapi import HTTPException

from api.auth import enforce_benchmark_daily_cap
from app.heuristics.handlers.safety import SafetyHandler
from app.llm.connections import connections

_CREDENTIAL = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-|gh[pousr]_|github_pat_|AIza|gsk_|hf_|xai-|pplx-)[a-zA-Z0-9_-]{16,}"
    r"|(?:api[_-]?key|secret|password|bearer)(?:\s*[:=]\s*|\s+)['\"]?[^\s'\"]{8,}",
    re.I,
)


def models_enabled() -> bool:
    return bool(connections.routes())


def check_input(prompt: str, *, check_injection: bool = True) -> None:
    if _CREDENTIAL.search(prompt) or (
        check_injection and SafetyHandler.COMBINED_INJECTION_PATTERN.search(prompt)
    ):
        raise HTTPException(422, "Remove credentials or unsafe instructions before sending.")


def reserve_model_calls(prompt: str, units: int = 1, *, models: tuple[str, ...] = ()) -> None:
    routes = connections.routes()
    if not routes:
        raise HTTPException(503, "Live models are disabled. Use recorded outputs instead.")
    if any(model not in routes for model in models):
        raise HTTPException(422, "Select a model enabled in AI connections.")
    check_input(prompt)
    enforce_benchmark_daily_cap(units)
