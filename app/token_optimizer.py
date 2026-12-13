from __future__ import annotations

from dataclasses import dataclass
import re
from typing import List, Optional, Tuple

from app.text_utils import estimate_tokens


_FENCE_OPEN_RE = re.compile(r"^\s*(```+|~~~+)")
_FENCE_BOUNDARY_RE = re.compile(r"([^\n`~])(```+|~~~+)([^\n]*\n)")
_MULTI_SPACE_RE = re.compile(r"[ \t]{2,}")


@dataclass(frozen=True)
class OptimizeStats:
    before_chars: int
    after_chars: int
    before_tokens: int
    after_tokens: int
    passes: int
    met_max_chars: bool
    met_max_tokens: bool
    changed: bool


def optimize_text(
    text: str,
    *,
    max_chars: Optional[int] = None,
    max_tokens: Optional[int] = None,
    token_ratio: float = 4.0,
) -> Tuple[str, OptimizeStats]:
    """Deterministically shorten text without changing semantic content.

    This is a conservative optimizer intended to reduce LLM prompt cost by removing
    redundant whitespace and duplication while preserving Markdown structure.

    - Fenced code blocks (``` / ~~~) are preserved verbatim.
    - The optimizer is best-effort for budgets; it will not truncate content.
    """

    src = text or ""
    before_chars = len(src)
    before_tokens = estimate_tokens(src, token_ratio=token_ratio)

    # A budget never permits deleting constraints or altering Markdown nesting.
    out = _optimize_once(src, level=1)
    if len(out) > len(src):
        out = src

    after_chars = len(out)
    after_tokens = estimate_tokens(out, token_ratio=token_ratio)

    met_chars = max_chars is None or after_chars <= max_chars
    met_tokens = max_tokens is None or after_tokens <= max_tokens

    return (
        out,
        OptimizeStats(
            before_chars=before_chars,
            after_chars=after_chars,
            before_tokens=before_tokens,
            after_tokens=after_tokens,
            passes=1,
            met_max_chars=met_chars,
            met_max_tokens=met_tokens,
            changed=(out != src),
        ),
    )


def _meets_budget(
    text: str,
    *,
    max_chars: Optional[int],
    max_tokens: Optional[int],
    token_ratio: float = 4.0,
) -> bool:
    if max_chars is not None and len(text) > max_chars:
        return False
    if max_tokens is not None and estimate_tokens(text, token_ratio=token_ratio) > max_tokens:
        return False
    return True


def _optimize_once(text: str, *, level: int) -> str:
    chunks = _split_fenced_code(text)
    rendered = []
    for i, (kind, chunk) in enumerate(chunks):
        if kind == "code":
            rendered.append(chunk)
        else:
            prose = _optimize_markdown_text(chunk, level=level)
            if i < len(chunks) - 1 and chunk.endswith("\n") and not prose.endswith("\n"):
                prose += "\n"
            if i == len(chunks) - 1:
                prose = prose.rstrip("\n")
            rendered.append(prose)
    output = "".join(rendered)
    return (
        output.replace("\n", "\r\n")
        if "\r\n" in text and "\n" not in text.replace("\r\n", "")
        else output
    )


def _normalize_fence_boundaries(text: str) -> str:
    """Ensure fence lines start at beginning of a line.

    This prevents a multi-pass optimizer from accidentally merging a fence line
    into a previous paragraph (e.g., removing the newline before ```), which
    would break fence detection on subsequent passes.
    """

    s = (text or "").replace("\r\n", "\n")
    # Insert a newline before a fence line when it is preceded by a non-newline.
    # Example: "Intro```python\n" -> "Intro\n```python\n"
    s = _FENCE_BOUNDARY_RE.sub(r"\1\n\2\3", s)
    return s


def _split_fenced_code(text: str) -> List[Tuple[str, str]]:
    """Split into [('text'|'code', chunk)] preserving fence blocks verbatim."""

    s = (text or "").replace("\r\n", "\n")
    lines = s.splitlines(keepends=True)

    parts: List[Tuple[str, str]] = []
    buf: List[str] = []

    in_fence = False
    fence_marker = ""

    def flush(kind: str):
        nonlocal buf
        if not buf:
            return
        parts.append((kind, "".join(buf)))
        buf = []

    for line in lines:
        if not in_fence:
            m = _FENCE_OPEN_RE.match(line)
            if m:
                flush("text")
                in_fence = True
                fence_marker = m.group(1)
                buf.append(line)
            else:
                buf.append(line)
            continue

        # in fence
        buf.append(line)
        if _is_fence_close(line, fence_marker):
            flush("code")
            in_fence = False
            fence_marker = ""

    flush("code" if in_fence else "text")
    return parts


def _is_fence_close(line: str, fence_marker: str) -> bool:
    if not fence_marker:
        return False
    stripped = line.strip()
    if not stripped:
        return False
    fence_char = fence_marker[0]
    if fence_char not in ("`", "~"):
        return False
    # Close when we see a fence of the same char and at least the same length,
    # and no other content on the line.
    # Bolt Optimization: Avoid re.match overhead; startswith + strip is ~7x faster.
    return stripped.startswith(fence_marker) and not stripped.strip(fence_char)


def _optimize_markdown_text(text: str, *, level: int) -> str:
    s = (text or "").replace("\r\n", "\n")

    compacted: list[str] = []
    comment = False
    for line in s.split("\n"):
        if comment or "<!--" in line:
            comment = "-->" not in line
            compacted.append(line)
            continue
        if not line.strip():
            if not compacted or compacted[-1]:
                compacted.append("")
            continue
        # Repeated data rows, shell arguments and constraint clauses can be meaningful.
        if (
            line[0].isspace()
            or re.search(r"""[\x60"'{}<>/\\|:=\[\]0-9]""", line)
            or line.startswith(("#", "-", "*", "+"))
            or line.endswith("  ")
        ):
            compacted.append(line)
            continue
        normalized = _normalize_line(line, level=level)
        if (
            compacted
            and compacted[-1] == normalized
            and re.fullmatch(r"[A-Za-z ]+[.!?]?", normalized)
            and not re.search(
                r"\b(?:no|never|not|only|must|except|asla|sadece)\b", normalized, re.I
            )
        ):
            continue
        compacted.append(normalized)
    return "\n".join(compacted)


_LIST_RE = re.compile(r"^(\s*)([-*+]|\d+[.)])\s+")


def _normalize_line(line: str, *, level: int) -> str:
    ln = line

    # Keep indented code blocks and tables untouched.
    if ln.startswith("    ") or ln.startswith("\t"):
        return ln
    if "|" in ln and _looks_like_table_row(ln):
        return ln

    # Optionally remove indentation before list markers (safe: doesn't change content).
    if level >= 3:
        m = _LIST_RE.match(ln)
        if m:
            ln = ln[len(m.group(1)) :]

    # Normalize spaces after list markers.
    m = _LIST_RE.match(ln)
    if m:
        prefix = ln[: m.end()]
        rest = ln[m.end() :]
        rest = _MULTI_SPACE_RE.sub(" ", rest).strip()
        return prefix + rest

    # Collapse internal runs of spaces/tabs.
    if level >= 1:
        if "  " in ln or "\t" in ln:
            # Bolt Optimization: Avoid regex sub overhead if there are no multi-spaces/tabs (~2x faster)
            ln = _MULTI_SPACE_RE.sub(" ", ln).strip()
        else:
            ln = ln.strip()
    return ln


def _looks_like_table_row(line: str) -> bool:
    # Conservative: if there are 2+ pipes, treat as table-ish.
    return line.count("|") >= 2
