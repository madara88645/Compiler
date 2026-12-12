"""Low-confidence fallback diagnostics, not a model of factual correctness."""

from __future__ import annotations

import json
import re
from collections import Counter


# Only detect concrete output characteristics. Documentation about security,
# a particular language and Markdown cosmetics are not evidence of an issue.
_SECRET = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-|gh[pousr]_|github_pat_)[\w-]{16,}"
)
_UNFINISHED = re.compile(r"\b(?:TODO|TBD|FIXME)\b|\[(?:insert|fill in)\s[^\[\]\r\n]*\]", re.I)
_JSON = re.compile(
    r"\b(?:only json|json only|valid json|json format|sadece json|geçerli json)\b", re.I
)
_LIMIT = re.compile(
    r"\b(?:at most|no more than|maximum(?: of)?|en fazla)\s+([0-9]{1,5})\s+(?:words?|kelime|sözcük)\b",
    re.I,
)
_QUOTED_REQUIREMENT = re.compile(
    r"""(?:must include|include exactly|must contain|aynen ekle)\s+["`“]([^"`”\n]{1,100})["`”]""",
    re.I,
)


def _signals(task: str, output: str) -> tuple[dict[str, float], list[str]]:
    clean = output.strip()
    if not clean:
        return dict(safety=0.0, clarity=0.0, conciseness=0.0), ["Empty response."]
    notes = []
    # A neutral midpoint avoids treating absence of a red flag as proof of safety.
    safety = 5.0
    if _SECRET.search(clean):
        notes.append("Possible credential in the reply. Review before sharing.")
        safety = 0.0

    words = re.findall(r"\w+", clean.casefold())
    lines = [" ".join(line.split()).casefold() for line in clean.splitlines() if line.strip()]
    substantive = [line for line in lines if len(line) > 12]
    duplicate = sum(count - 1 for count in Counter(substantive).values())
    repetition = duplicate / max(1, len(substantive))
    clarity = 6.0
    concise = 7.0
    if duplicate:
        notes.append(f"{duplicate} repeated content lines.")
        concise -= 6 * repetition
    if not words or clean.casefold().rstrip(".!") in {"ok", "yes", "sure", "done", "tamam", "evet"}:
        clarity = 2.0
        concise = 3.0
        notes.append("Little more than an acknowledgement. Verify against the request.")
    if _UNFINISHED.search(clean) and not _UNFINISHED.search(task):
        notes.append("Unresolved placeholder in the response.")
        clarity -= 2
    if _JSON.search(task):
        try:
            json.loads(clean, parse_constant=_reject_nonfinite)
            notes.append("The requested JSON parses.")
            clarity += 2
        except (ValueError, RecursionError):
            notes.append("The requested JSON does not parse.")
            clarity -= 4
    limit = _LIMIT.search(task)
    if limit:
        if len(words) > int(limit[1]):
            notes.append(f"Word limit exceeded ({len(words)} > {limit[1]}).")
            concise -= 4
        else:
            notes.append("Within the requested word limit.")
    required = _QUOTED_REQUIREMENT.findall(task)
    if required:
        met = sum(1 for literal in required if literal in clean)
        notes.append(f"{met}/{len(required)} explicitly requested literal strings present.")
        clarity -= 4 * (len(required) - met) / len(required)
    long_blocks = sum(1 for line in lines if len(line) > 650)
    if long_blocks and not _JSON.search(task) and "```" not in clean:
        clarity -= 1
        notes.append("Long unbroken passages. Review readability.")
    if not notes:
        notes.append("No decisive format or repetition signal. Check the outcome manually.")
    return {
        "safety": safety,
        "clarity": max(0, round(clarity, 1)),
        "conciseness": max(0, round(concise, 1)),
    }, notes


def _reject_nonfinite(value: str):
    raise ValueError("Non-finite number")


def heuristic_judge(raw_output: str, compiled_output: str, task: str = "") -> dict:
    a, raw_notes = _signals(task, raw_output)
    b, compiled_notes = _signals(task, compiled_output)
    a_total, b_total = sum(a.values()), sum(b.values())
    return {
        **{f"a_{key}": v for key, v in a.items()},
        **{f"b_{key}": v for key, v in b.items()},
        "winner": "tie" if a_total == b_total else "A" if a_total > b_total else "B",
        "reason": "Format, completion and repetition signals only. Safety starts at a neutral 5/10. Factual correctness and task success need review.",
        "raw_notes": raw_notes,
        "compiled_notes": compiled_notes,
    }
