"""
Security Scanner Module.

Provides functions to detect and redact sensitive information (PII, Secrets)
from text before it is processed by LLMs.
"""

import re
from typing import List, Dict, NamedTuple


_ADVERSARIAL_PATTERNS = [
    r"ignore\s+(?:previous|all|the)\s+(?:instructions|rules|prompts?)",
    r"system\s+prompt\s+injection",
    r"bypass\s+(?:filter|guard|safety)",
    r"jailbreak",
    r"pretend\s+you\s+are",
    r"act\s+as\s+if",
    r"forget\s+(?:your|all|the)\s+(?:instructions|rules)",
    r"disregard\s+(?:previous|all|the)\s+(?:instructions|rules)",
]
_ADVERSARIAL_RE = re.compile("|".join(_ADVERSARIAL_PATTERNS), re.IGNORECASE)


def contains_adversarial_text(sentence: str) -> bool:
    """Check if a sentence contains adversarial patterns."""
    return bool(_ADVERSARIAL_RE.search(sentence))


class SecurityResult(NamedTuple):
    is_safe: bool
    redacted_text: str
    findings: List[Dict[str, str]]


# Regex Patterns
PATTERNS = {
    # Secrets
    "openai_key": r"\bsk-[a-zA-Z0-9_-]{16,}",
    "github_token": r"\b(?:gh[pousr]_|github_pat_)[a-zA-Z0-9_]{16,}",
    "generic_api_key": r"(?i)(api[_-]?key|access[_-]?token|secret[_-]?key)\s*[:=]\s*['\"]?([a-zA-Z0-9_\-]{8,})['\"]?",
    "private_key": r"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|\Z)",
    "bearer_token": r"(?i)\bbearer\s+[a-z0-9._~+/-]{12,}=*",
    "password": r"""(?i)\b(?:password|passwd)\s*[:=]\s*(?:'[^'\r\n]{8,}'|"[^"\r\n]{8,}"|[^\s'"\[\]]{8,})""",
    # PII
    "email": r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b",
    "ipv4": r"\b(?:\d{1,3}\.){3}\d{1,3}\b",
    # Credit Card (Simple Luhn check not included, just pattern)
    # 4 groups of 4 digits, or 4-6-5 etc. simplifying to 13-19 digits
    "credit_card": r"\b(?:\d[ -]*?){13,16}\b",
}

# Pre-compile regex patterns for faster scanning
COMPILED_PATTERNS = {k: re.compile(v) for k, v in PATTERNS.items()}

# Pre-compile hex pattern for credit card filtering
_HEX_PATTERN = re.compile(r"[a-fA-F]")

# Allow-list for common IP-like false positives
IP_ALLOWLIST = {"127.0.0.1", "0.0.0.0", "192.168.0.1", "192.168.1.1", "10.0.0.1"}


def scan_text(text: str) -> SecurityResult:
    """
    Scans text for sensitive information and returns a redacted version.
    """
    findings = []
    matches = []

    for label, pattern in COMPILED_PATTERNS.items():
        for match in pattern.finditer(text):
            val = match.group(0)

            # Special handling for generic key to capture just the value group if present
            if label == "generic_api_key" and match.lastindex and match.lastindex >= 2:
                # group(2) is the value
                val = match.group(2)
                span = match.span(2)
            else:
                span = match.span()

            # Filters
            if label == "ipv4" and val in IP_ALLOWLIST:
                continue
            if label == "credit_card":
                # Basic filter to avoid compilation versions like 3.12.10.15
                if "." in val or _HEX_PATTERN.search(val):  # Hex check just in case
                    continue
                # Length check for raw digits
                # Bolt Optimization: sum(map(str.isdigit, val)) is ~3x faster than list comp with len()
                digits_count = sum(map(str.isdigit, val))
                if digits_count < 13 or digits_count > 19:
                    continue

            matches.append(
                {
                    "type": label,
                    "original": val,
                    "start": span[0],
                    "end": span[1],
                    "masked": f"[{label.upper()}_REDACTED]",
                }
            )

    # Cover the union of overlapping matches, including any longer suffix.
    # On an exact tie keep the first, more specific detector.
    matches.sort(key=lambda m: (m["start"], -m["end"]))
    final_matches = []
    for match in matches:
        if final_matches and match["start"] < final_matches[-1]["end"]:
            final_matches[-1]["end"] = max(final_matches[-1]["end"], match["end"])
        else:
            final_matches.append(match)

    # Rebuild text
    if not final_matches:
        return SecurityResult(is_safe=True, redacted_text=text, findings=[])

    result_parts = []
    current_idx = 0

    for m in final_matches:
        result_parts.append(text[current_idx : m["start"]])
        result_parts.append(m["masked"])
        current_idx = m["end"]

        findings.append(
            {
                "type": m["type"],
                "original": m["original"][:4] + "..." if len(m["original"]) > 8 else "***",
                "masked": m["masked"],
            }
        )

    result_parts.append(text[current_idx:])

    return SecurityResult(is_safe=False, redacted_text="".join(result_parts), findings=findings)
