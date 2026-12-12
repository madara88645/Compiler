"""Read-only triage over a bounded PR set. A review order is never merge approval."""

from __future__ import annotations

from collections import defaultdict
from hashlib import sha256
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.pr_safety.analyzer import analyze_pr_safety
from app.pr_safety.path_rules import DOC_EXTENSIONS, is_test_file, normalize_path

CI = Literal["unknown", "passing", "pending", "failing"]
MAX_PATCH = 24_000
MAX_FILES = 100
MAX_PULLS = 12


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str = Field(min_length=1, max_length=512)
    previous: str | None = Field(default=None, max_length=512)
    status: Literal["added", "modified", "removed", "renamed", "copied", "changed", "unchanged"] = (
        "modified"
    )
    patch: str | None = Field(default=None, max_length=MAX_PATCH)
    truncated: bool = False

    @field_validator("path", "previous")
    @classmethod
    def check_path(cls, value: str | None) -> str | None:
        if value is None:
            return None
        path = normalize_path(value)
        if (
            re.match(r"^[A-Za-z]:/", path)
            or any(part in ("", ".", "..") for part in path.split("/"))
            or any(ord(c) < 32 for c in value)
        ):
            raise ValueError("Expected a relative repository path")
        return path


class Pull(BaseModel):
    model_config = ConfigDict(extra="forbid")
    number: int = Field(gt=0, le=999999999)
    title: str = Field(min_length=1, max_length=512)
    description: str = Field(default="", max_length=8000)
    files: list[Change] = Field(default_factory=list, max_length=MAX_FILES)
    complete: bool = True
    ci: CI = "unknown"
    behind: int | None = Field(default=None, ge=0)
    draft: bool = False
    head: str | None = Field(default=None, pattern=r"^[a-f0-9]{40}$")

    @model_validator(mode="after")
    def bounded(self):
        if len({f.path for f in self.files}) != len(self.files):
            raise ValueError("Duplicate paths in a pull request")
        if sum(len(f.patch or "") for f in self.files) > 240_000:
            raise ValueError("Too much patch data in one pull request")
        return self


class Queue(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pulls: list[Pull] = Field(min_length=1, max_length=MAX_PULLS)

    @model_validator(mode="after")
    def unique_numbers(self):
        if len({p.number for p in self.pulls}) != len(self.pulls):
            raise ValueError("Each pull request must have a unique number")
        return self


_DEFINITION = re.compile(
    r"^\s*(?:(?:export|async|public|private|static)\s+)*(?:def|class|function)\s+([A-Za-z_]\w*)"
)
_PERF = re.compile(r"\b(perf|faster|speed|optimi[sz]\w*|performance)\b", re.I)
_VALIDATION = re.compile(
    r"(?im)^#{0,4}\s*(?:validation|testing|test plan|tests run|how to test)\s*:?\s*$"
)


_HUNK = re.compile(r"^@@ -(\d{1,9})(?:,\d+)? \+(\d{1,9})(?:,\d+)? @@")


def _edits(file: Change) -> tuple[set[str], dict[str, int | None], str | None]:
    """Collect exact changed blocks, removed definitions and the first diff anchor."""
    if not file.patch or file.truncated:
        return set(), {}, None
    added: set[str] = set()
    removed: dict[str, int | None] = {}
    digests: set[str] = set()
    edits: list[str] = []
    old = new = None
    anchor = None

    def end_block() -> None:
        if sum(len(line[1:].strip()) for line in edits) >= 12:
            digests.add(sha256("\n".join(edits).encode()).hexdigest())
        edits.clear()

    for line in file.patch.splitlines():
        if line.startswith("@@"):
            end_block()
            hunk = _HUNK.match(line)
            old, new = map(int, hunk.groups()) if hunk else (None, None)
            continue
        if old is None and line.startswith(("--- ", "+++ ")):
            continue
        if line.startswith(("+", "-")):
            edits.append(line)
            symbol = _DEFINITION.match(line[1:])
            if line.startswith("+"):
                if symbol:
                    added.add(symbol.group(1))
                if new is not None:
                    anchor = anchor or f"+{new}"
                    new += 1
            else:
                if symbol:
                    removed.setdefault(symbol.group(1), old)
                if old is not None:
                    anchor = anchor or f"-{old}"
                    old += 1
        elif old is not None and new is not None and line.startswith(" "):
            old += 1
            new += 1

    end_block()
    return digests, {k: line for k, line in removed.items() if k not in added}, anchor


def _signature(pull: Pull) -> tuple | None:
    if not pull.complete or not pull.files or any(not f.patch or f.truncated for f in pull.files):
        return None
    return tuple(
        sorted(
            (f.path, f.previous or "", f.status, sha256(f.patch.encode()).digest())
            for f in pull.files
        )
    )


def analyze_queue(queue: Queue) -> list[dict]:
    by_path = defaultdict(dict)
    deleted = defaultdict(list)
    symbols_by_pull = defaultdict(list)
    anchors = defaultdict(dict)
    signatures = {p.number: _signature(p) for p in queue.pulls}
    for p in queue.pulls:
        for file in p.files:
            digests, symbols, anchor = _edits(file)
            if anchor:
                anchors[p.number][file.path] = anchor
            for name, line in symbols.items():
                if len(symbols_by_pull[p.number]) >= 32:
                    break
                symbols_by_pull[p.number].append(
                    {"path": file.path, "symbol": name[:120], "line": line}
                )
            by_path[file.path][p.number] = digests
            if file.previous:
                by_path[file.previous].setdefault(p.number, set())
            if file.status == "removed":
                deleted[p.number].append(f"Removed file: {file.path}")
            elif symbols:
                deleted[p.number].append(
                    f"{file.path} lost definitions in the diff: {', '.join(sorted(symbols)[:5])[:480]}"
                )
    output = []
    for p in queue.pulls:
        paths = list(dict.fromkeys(path for f in p.files for path in (f.path, f.previous) if path))
        matching = [
            n
            for n, signature in signatures.items()
            if n != p.number and signature and signature == signatures[p.number]
        ]
        report = analyze_pr_safety(
            p.title, _VALIDATION.split(p.description, 1)[0], paths, commits_behind=p.behind
        )
        related = []
        for path in paths:
            colliders = by_path[path]
            for number, digests in colliders.items():
                if number != p.number:
                    related.append(
                        {
                            "number": number,
                            "path": path,
                            "sameEdit": bool(colliders[p.number] & digests),
                        }
                    )
        complete = bool(p.files) and p.complete
        missing = sum(not f.patch or f.truncated for f in p.files)
        reasons = []
        if not complete:
            reasons.append("File inventory is incomplete. Verify the full diff.")
        if p.ci == "failing":
            reasons.append("At least one reported check failed.")
        if report.verdict == "rebase":
            reasons.append("Branch is stale against its base.")
        if report.verdict == "split":
            reasons.append("Broad change. Check unrelated edits before proceeding.")
        reasons += deleted[p.number][:8]
        if report.risky_areas.hits:
            reasons.append(
                "Sensitive paths: "
                + ", ".join(sorted({h.category for h in report.risky_areas.hits}))
            )
        same = bool(matching) or any(r["sameEdit"] for r in related)
        docs = complete and all(
            path.lower().endswith(tuple(DOC_EXTENSIONS))
            or path.rsplit("/", 1)[-1].lower() in {"readme", "changelog"}
            for path in paths
        )
        if reasons:
            action = "Inspect first"
        elif same:
            action = "Compare edits"
        elif docs and report.scope_match.status == "ok":
            action = "Read docs"
        elif _PERF.search(p.title):
            action = "Check evidence"
            reasons.append("Verify a reproducible before/after measurement.")
        else:
            action = "Review changes"
        if matching:
            reasons.append(
                "All supplied patches and paths match "
                + ", ".join(f"#{n}" for n in matching)
                + ". Verify the base revisions separately."
            )
        elif same:
            reasons.append(
                "A matching changed block appears in another PR. Check the remaining changes separately."
            )
        elif related:
            reasons.append(
                "Another PR touches the same path. This alone does not prove duplication."
            )
        reasons += report.scope_match.notes[:2]
        if p.draft:
            reasons.append("Draft PR.")
        if not docs and any(is_test_file(path) for path in paths):
            reasons.append("Test files changed. Confirm that they exercise the requested behavior.")
        elif report.test_coverage.gaps:
            reasons.append(
                "No matching test changes found. Check existing coverage or request evidence."
            )
        if missing:
            reasons.append(
                f"{missing} patch(es) missing or truncated. Edit matching is incomplete."
            )
        if p.behind is None:
            reasons.append("Branch freshness unknown.")
        if p.ci == "unknown":
            reasons.append("No verified CI result.")
        elif p.ci == "pending":
            reasons.append("Checks are still running.")
        # The independent path analyzer has no CI or draft information. Never
        # promote its optimistic verdict to a merge decision in the review queue.
        verdict = report.verdict
        if not complete or p.ci == "failing" or p.draft:
            verdict = "hold"
        elif verdict == "merge":
            verdict = "review"
        output.append(
            {
                "number": p.number,
                "title": p.title,
                "head": p.head,
                "action": action,
                "reasons": reasons,
                "paths": paths,
                "matching": matching,
                "behind": p.behind,
                "anchors": anchors[p.number],
                "diffIds": {f.path: sha256(f.path.encode()).hexdigest() for f in p.files},
                "removedDefinitions": symbols_by_pull[p.number],
                "ci": p.ci,
                "draft": p.draft,
                "complete": complete,
                "related": related,
                "verdict": verdict,
                "tests": report.test_coverage.test_files,
            }
        )
    order = ["Inspect first", "Compare edits", "Check evidence", "Review changes", "Read docs"]
    return sorted(
        output, key=lambda row: (order.index(row["action"]), row["draft"], -row["number"])
    )
