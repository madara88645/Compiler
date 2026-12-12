"""Read-only public GitHub data. No OAuth, owner tokens, raw URLs or write operations."""

from __future__ import annotations

import asyncio
import json
import re

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from api.auth import rate_limit_by_ip, verify_api_key_if_required
from app.pr_safety.queue import MAX_FILES, MAX_PATCH, MAX_PULLS, Change, Pull, Queue, analyze_queue

router = APIRouter(
    prefix="/review",
    tags=["Review center"],
    dependencies=[Depends(verify_api_key_if_required), Depends(rate_limit_by_ip)],
)
_REPOSITORY = re.compile(
    r"(?:https://github\.com/)?([a-zA-Z0-9][a-zA-Z0-9-]{0,38})/([a-zA-Z0-9_.-]{1,100})/?"
)
_SHA = re.compile(r"[a-f0-9]{40}")
_HEADERS = {"Accept": "application/vnd.github+json", "User-Agent": "PromptCompiler-Review"}


class RepoRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    repository: str = Field(min_length=3, max_length=180)
    page: int = Field(default=1, ge=1, le=100)
    number: int | None = Field(default=None, gt=0, le=999999999)

    @field_validator("repository")
    @classmethod
    def clean(cls, value: str) -> str:
        match = _REPOSITORY.fullmatch(value.strip())
        if not match or match[2] in {".", ".."}:
            raise ValueError("Use owner/repository or a public github.com repository URL")
        return f"{match[1]}/{match[2]}"


async def _read(client: httpx.AsyncClient, path: str):
    async with client.stream("GET", path) as response:
        if response.status_code == 404:
            raise HTTPException(404, "Public repository or pull request not found.")
        if response.status_code in (403, 429):
            raise HTTPException(
                429, "GitHub access is limited. Try again later or import a PR file."
            )
        if response.status_code != 200:
            raise HTTPException(502, "Unable to retrieve this public GitHub resource.")
        content = bytearray()
        async for chunk in response.aiter_bytes(chunk_size=65536):
            if len(content) + len(chunk) > 1_500_000:
                raise HTTPException(413, "GitHub response too large. Import a smaller file.")
            content.extend(chunk)
        return json.loads(content)


async def _optional(client, path):
    try:
        return await _read(client, path)
    except (HTTPException, httpx.HTTPError, ValueError):
        return None


def _checks(raw):
    checks = (raw or {}).get("check_runs", [])
    if not checks:
        return "unknown"
    if any(
        r.get("conclusion")
        in {"failure", "cancelled", "timed_out", "action_required", "startup_failure", "stale"}
        for r in checks
    ):
        return "failing"
    if any(r.get("status") != "completed" for r in checks):
        return "pending"
    if len(checks) != raw.get("total_count") or not any(
        r.get("conclusion") == "success" for r in checks
    ):
        return "unknown"
    return (
        "passing"
        if all(r.get("conclusion") in {"success", "neutral", "skipped"} for r in checks)
        else "unknown"
    )


def _changes(files):
    result = []
    remaining = 240_000
    for item in files[:MAX_FILES]:
        patch = item.get("patch") or ""
        limit = min(remaining, MAX_PATCH)
        text = patch[:limit]
        remaining -= len(text)
        # GitHub may omit patch text or shorten diffs even in a complete file listing.
        additions = sum(s.startswith("+") for s in text.splitlines())
        deletions = sum(s.startswith("-") for s in text.splitlines())
        result.append(
            Change(
                path=item["filename"],
                previous=item.get("previous_filename"),
                status=item.get("status", "modified"),
                patch=text or None,
                truncated=len(patch) > limit
                or additions != item.get("additions", additions)
                or deletions != item.get("deletions", deletions),
            )
        )
    return result


async def _pull(client, row, slots):
    number = int(row["number"])
    sha = row["head"]["sha"]
    base = row["base"]["sha"]
    if not _SHA.fullmatch(sha) or not _SHA.fullmatch(base):
        raise ValueError("Invalid commit reference")
    async with slots:
        files = await _optional(client, f"pulls/{number}/files?per_page={MAX_FILES}")
        checks = await _optional(client, f"commits/{sha}/check-runs?per_page=100")
        comparison = await _optional(client, f"compare/{base}...{sha}?per_page=1")
    complete = (
        isinstance(files, list)
        and bool(files)
        and len(files) < MAX_FILES
        and row.get("changed_files", len(files)) == len(files)
    )
    return Pull(
        number=number,
        title=row["title"][:512],
        description=(row.get("body") or "")[:8000],
        draft=bool(row.get("draft")),
        head=sha,
        ci=_checks(checks),
        behind=(comparison or {}).get("behind_by"),
        complete=complete,
        files=_changes(files or []),
    )


async def _github(request: RepoRequest, *, activity: bool):
    target = request.repository
    async with httpx.AsyncClient(
        base_url=f"https://api.github.com/repos/{target}/",
        headers=_HEADERS,
        timeout=7.0,
        follow_redirects=False,
    ) as client:
        meta = await _read(client, f"https://api.github.com/repos/{target}")
        if meta.get("private") is not False or meta.get("full_name", "").lower() != target.lower():
            raise HTTPException(404, "Only public GitHub repositories are supported.")
        if activity:
            commits, issues = await asyncio.gather(
                _read(client, "commits?per_page=6"),
                _read(client, "issues?sort=updated&state=open&per_page=15"),
            )
            return {
                "repository": target,
                "branch": meta.get("default_branch"),
                "language": meta.get("language"),
                "description": (meta.get("description") or "")[:300],
                "commits": [
                    {
                        "sha": c["sha"],
                        "title": c["commit"]["message"].split("\n")[0][:256],
                        "date": c["commit"]["committer"]["date"],
                    }
                    for c in commits
                ],
                "items": [
                    {
                        "number": p["number"],
                        "title": p["title"][:256],
                        "pr": "pull_request" in p,
                        "date": p["updated_at"],
                    }
                    for p in issues
                ],
            }
        if request.number:
            rows = [await _read(client, f"pulls/{request.number}")]
        else:
            rows = await _read(
                client,
                f"pulls?state=open&sort=updated&direction=desc&per_page={MAX_PULLS}&page={request.page}",
            )
        slots = asyncio.Semaphore(4)
        pulls = await asyncio.gather(*(_pull(client, row, slots) for row in rows[:MAX_PULLS]))
        return {
            "repository": target,
            "more": len(rows) == MAX_PULLS,
            "results": analyze_queue(Queue(pulls=pulls)) if pulls else [],
        }


async def _bounded(request: RepoRequest, activity: bool = False):
    try:
        return await asyncio.wait_for(_github(request, activity=activity), timeout=32)
    except (
        httpx.HTTPError,
        asyncio.TimeoutError,
        ValidationError,
        ValueError,
        TypeError,
        KeyError,
        AttributeError,
    ):
        raise HTTPException(
            502, "Could not load complete GitHub metadata. Retry or import a file."
        ) from None


@router.post("/github")
async def github(request: RepoRequest):
    return await _bounded(request)


@router.post("/activity")
async def activity(request: RepoRequest):
    return await _bounded(request, True)


@router.post("/queue")
def queue(req: Queue):
    return {"repository": None, "more": False, "results": analyze_queue(req)}
