"""Small, deterministic guards for optimizer output fidelity.

The optimizer is allowed to rewrite prose, but it must not silently discard
machine-readable prompt material.  These checks are intentionally conservative
and return the source text when a required marker disappears.
"""

from __future__ import annotations

from dataclasses import dataclass
from collections import Counter
import re


_PLACEHOLDER_RE = re.compile(r"\{\{[^{}\n]{1,200}\}\}|\$\{[^{}\n]{1,200}\}")
_URL_RE = re.compile(r"https?://[^\s<>'\"]+")
_FENCE_LINE_RE = re.compile(r"^\s*(`{3,}|~{3,})([^\n]*)$")
_INLINE_CODE_RE = re.compile(r"(?<!`)`([^`\n]+)`(?!`)")
# Match complete runs first, then check for a path separator in Python.
# Requiring a slash after a greedy first segment can force regex backtracking.
_FILE_RE = re.compile(r"[\w.-]+(?:/[\w.-]+)*")
_NUMBER_RE = re.compile(r"(?<![\w.])[-+]?\d+(?:[.,:/-]\d+)*(?:%|ms|s|[kmg]b|px|x)?(?!\w)", re.I)
_QUOTED_RE = re.compile(r""""[^"\n]{1,500}"|(?<!\w)'[^'\n]{1,500}'(?!\w)|“[^”\n]{1,500}”""")
_COMMAND_RE = re.compile(
    r"(?m)^[ \t]*(?:\$[ \t]+)?(?:python3?|pytest|git|npm|npx|yarn|pnpm|uv|cargo|go|make|docker|bun)[ \t]+[^\r\n]+"
)
_GUARD_RE = re.compile(
    r"\b(?:must(?:n't)?|not|never|no|only|without|avoid|except|exactly|at (?:least|most)|"
    r"don't|cannot|can't|unless|asla|sadece|yalnızca|hariç|en (?:az|fazla)|"
    r"yapma|silme|değiştirme|ekleme|yazma|gönderme|kullanma|paylaşma|dokunma|"
    r"\w+(?:mayın|meyin|mamalı|memeli|mamalıdır|memelidir))\b",
    re.I,
)


def _constraints(text: str) -> list[str]:
    """Lock constraint clauses, so moving 'not' between verbs cannot pass a word count."""
    return [
        " ".join(clause.split()).casefold().rstrip(".!?")
        for clause in re.split(r"[\r\n]+|(?<=[.!?])\s+", text)
        if _GUARD_RE.search(clause)
    ]


@dataclass(frozen=True)
class FidelityCheck:
    text: str
    preserved: bool
    missing: tuple[str, ...] = ()


def _fence_blocks(text: str) -> list[tuple[str, str]]:
    """Return (language, literal block) pairs, including closing fences."""

    blocks: list[tuple[str, str]] = []
    lines = (text or "").replace("\r\n", "\n").splitlines(keepends=True)
    current: list[str] = []
    marker = ""
    language = ""
    for line in lines:
        match = _FENCE_LINE_RE.match(line.rstrip("\n"))
        if not marker:
            if not match:
                continue
            marker, info = match.groups()
            language = info.strip().split()[0].lower() if info.strip() else ""
            current = [line]
            continue

        current.append(line)
        stripped = line.strip()
        if stripped.startswith(marker) and not stripped.strip(marker[0]):
            blocks.append((language, "".join(current)))
            current = []
            marker = ""
            language = ""

    if marker and current:
        # Preserve an unterminated fence as a protected literal block too.
        blocks.append((language, "".join(current)))
    return blocks


def _protected_values(source: str) -> list[tuple[str, str]]:
    values: list[tuple[str, str]] = []
    values.extend(("placeholder", value) for value in _PLACEHOLDER_RE.findall(source or ""))
    values.extend(("URL", value.rstrip(".,;:!?)]}")) for value in _URL_RE.findall(source or ""))
    values.extend(("inline code", value) for value in _INLINE_CODE_RE.findall(source or ""))
    for match in _FILE_RE.finditer(source or ""):
        value = match.group()
        if "/" not in value:
            continue
        start = match.start()
        if start and source[start - 1] == "/":
            prefix = "~/" if start >= 2 and source[start - 2] == "~" else "/"
            value = prefix + value
        values.append(("file path", value))
    return values


def check_fidelity(source: str, candidate: str, *, translation: bool = False) -> FidelityCheck:
    """Check protected prompt markers without judging ordinary prose changes."""

    original = source or ""
    result = candidate or ""
    candidate_for_checks = result.replace("\r\n", "\n")
    missing: list[str] = []

    if original.strip() and not result.strip():
        missing.append("non-empty prompt")

    source_blocks = _fence_blocks(original)
    if source_blocks:
        # Preserve the complete literal block.  Rewriting code inside a prompt
        # can change executable behavior even when its language label survives.
        for _language, block in source_blocks:
            if block not in candidate_for_checks:
                missing.append("fenced code block")
                break

    original_for_checks = original.replace("\r\n", "\n")
    before = Counter(_protected_values(original_for_checks))
    after = Counter(_protected_values(candidate_for_checks))
    for (kind, value), count in before.items():
        if value and after[kind, value] < count:
            missing.append(kind)
    for kind, pattern in (
        ("numeric constraint", _NUMBER_RE),
        ("quoted literal", _QUOTED_RE),
        ("command", _COMMAND_RE),
    ):
        if pattern.findall(original_for_checks) != pattern.findall(candidate_for_checks):
            missing.append(kind)
    guards = _constraints(original_for_checks)
    if guards and (not translation and guards != _constraints(candidate_for_checks)):
        missing.append("required or prohibited action")
    if translation and guards and not _constraints(candidate_for_checks):
        missing.append("required or prohibited action")

    unique_missing = tuple(dict.fromkeys(missing))
    return FidelityCheck(
        text=original if unique_missing else result,
        preserved=not unique_missing,
        missing=unique_missing,
    )


def apply_fidelity_guard(
    source: str,
    candidate: str,
    *,
    empty_on_failure: bool = False,
) -> tuple[str, list[str]]:
    """Return guarded text and user-facing warnings.

    Main optimization output falls back to the source so a valid prompt is
    always available.  Optional translated variants are hidden when invalid,
    because showing the original language as an English suggestion is confusing.
    """

    check = check_fidelity(source, candidate, translation=empty_on_failure)
    if check.preserved:
        return check.text, []

    details = ", ".join(check.missing)
    if empty_on_failure:
        return "", [
            f"English compact suggestion was hidden because it dropped protected content ({details})."
        ]
    return check.text, [
        f"Optimizer output dropped protected content ({details}); the original prompt was kept."
    ]
