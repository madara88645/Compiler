from __future__ import annotations

import re
import time
import anyio
from typing import Literal
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException

from api.auth import rate_limit_by_ip, verify_api_key_if_required
from api.live import reserve_model_calls, check_input
from app.authoring.plan import Kind, compact, make_plan
from app.authoring.render import model_brief, render, report
from app.routers.benchmark import SUPPORTED_BENCHMARK_MODELS
from pydantic import BaseModel, Field, field_validator, model_validator

from api.shared import _get_compiler, logger
from app.llm_engine.client import _sanitize_skill_definition_plain
from app.github_repo_context import (
    GitHubRepoAnalysisError,
    InvalidGitHubRepoUrl,
    analyze_public_github_repo,
)
from app.llm_engine.example_code import inspect_agent_example_code, inspect_skill_example_code

# HybridCompiler returns markdown error strings instead of raising. Those must not
# become successful HTTP artifacts that the UI can export or store.
_GENERATOR_ERROR_ARTIFACT_RE = re.compile(
    r"^#\s*Error\s*\n+Failed to generate (?:agent|skill):\s*(.+)$",
    re.IGNORECASE | re.DOTALL,
)


def _raise_if_generator_error_artifact(content: str, *, kind: str) -> None:
    match = _GENERATOR_ERROR_ARTIFACT_RE.match((content or "").strip())
    if not match:
        return
    message = match.group(1).strip() or f"{kind} generation failed."
    status_code = 504 if "timed out" in message.lower() else 500
    raise HTTPException(status_code=status_code, detail=message)


def _safe_repo_full_name(repo_url: str) -> str | None:
    try:
        parsed = urlparse((repo_url or "").strip())
        if parsed.netloc.lower() != "github.com":
            return None
        segments = [seg for seg in parsed.path.split("/") if seg]
        if len(segments) < 2:
            return None
        return f"{segments[0]}/{segments[1]}"
    except Exception:
        return None


def _log_repo_analyze_outcome(
    *,
    outcome: str,
    repo_url: str,
    started_at: float,
    repo_full_name: str | None = None,
    status_code: int | None = None,
    error_message: str | None = None,
) -> None:
    duration_ms = round((time.monotonic() - started_at) * 1000, 2)
    extra = {
        "event": "repo_analyze",
        "outcome": outcome,
        "repo_full_name": repo_full_name or _safe_repo_full_name(repo_url),
        "duration_ms": duration_ms,
    }
    if status_code is not None:
        extra["status_code"] = status_code
    if error_message:
        extra["error_message"] = error_message
    logger.info("repo_analyze outcome=%s", outcome, extra=extra)


router = APIRouter(tags=["generators"], dependencies=[Depends(verify_api_key_if_required)])

_MAX_DESCRIPTION_CHARS = 8_000


RepoContextMode = Literal["full", "compact"]


class GitHubRepoContextPayload(BaseModel):
    normalized_repo_url: str = Field(..., min_length=1, max_length=500)
    repo_full_name: str = Field(..., min_length=1, max_length=255)
    requested_ref: str | None = Field(default=None, max_length=255)
    requested_subdir: str | None = Field(default=None, max_length=500)
    default_branch: str | None = Field(default=None, max_length=255)
    summary: str = Field(..., min_length=1, max_length=1_500)
    summary_compact: str | None = Field(default=None, max_length=400)
    highlights: list[str] = Field(default_factory=list, max_length=6)
    files_used: list[str] = Field(default_factory=list, max_length=6)
    detected_stack: list[str] = Field(default_factory=list, max_length=6)

    # Security: Enforce strict length limits on list elements to prevent DoS via massive strings
    @field_validator("highlights", "files_used", "detected_stack", mode="after")
    @classmethod
    def validate_list_items_length(cls, items: list[str]) -> list[str]:
        if not items:
            return items
        for item in items:
            if len(item) > 1024:
                raise ValueError("Item in list exceeds maximum length of 1024 characters")
        return items


class GitHubRepoContextRequest(BaseModel):
    repo_url: str = Field(..., min_length=1, max_length=500)


class WorkflowRequest(BaseModel):
    description: str = Field(min_length=1, max_length=_MAX_DESCRIPTION_CHARS)
    language: Literal["auto", "tr", "en"] = "auto"
    profile: Literal[
        "auto",
        "code-review",
        "debug",
        "tests",
        "documentation",
        "data-analysis",
        "research",
        "implementation",
        "task",
    ] = "auto"

    @field_validator("description")
    @classmethod
    def nonempty(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Describe a task before generating.")
        return value


class PreviewRequest(WorkflowRequest, extra="forbid"):
    kind: Kind


class AuthorRequest(WorkflowRequest):
    include_example_code: bool = False
    repo_context: GitHubRepoContextPayload | None = None
    repo_context_mode: RepoContextMode = "full"
    enable_context_retrieval: bool = False

    # An omitted engine retains the original API contract. The web UI opts in explicitly.
    engine: Literal["local", "model"] | None = None
    model: str | None = None
    project_notes: str = Field(default="", max_length=8000)
    name: str = Field(default="", max_length=100)
    trigger: str = Field(default="", max_length=220)
    exclude: str = Field(default="", max_length=190)
    acceptance: str = Field(default="", max_length=480)
    allow_edits: bool = False

    @model_validator(mode="after")
    def validate_authoring(self):
        if self.engine == "model":
            if self.model not in SUPPORTED_BENCHMARK_MODELS:
                raise ValueError("Select an available model.")
        elif self.model is not None:
            raise ValueError("A model requires the model engine.")
        if self.engine and any(ord(c) < 32 and c not in "\n\r\t" for c in self.description):
            raise ValueError("Remove control characters from the task.")
        return self


class SkillGenRequest(AuthorRequest):
    pass


class AgentGenRequest(AuthorRequest):
    multi_agent: bool = False


class AuthorResponse(BaseModel):
    example_code_requested: bool
    example_code_present: bool
    example_code_warning: str | None
    authoring: dict | None = None


class SkillGenResponse(AuthorResponse):
    skill_definition: str


class AgentGenResponse(AuthorResponse):
    system_prompt: str


@router.post("/authoring/preview")
def preview_workflow(req: PreviewRequest, _: None = Depends(rate_limit_by_ip)):
    """Explain a routing decision before including any references or reserving usage."""
    check_input(req.description)
    plan = make_plan(req.kind, req.description, lang=req.language, profile=req.profile)
    return {
        "profile": plan.practice.id,
        "language": plan.lang,
        "signals": plan.signals,
        "deliverable": plan.artifact,
    }


@router.post("/repo-context/github", response_model=GitHubRepoContextPayload)
async def analyze_github_repo_endpoint(
    req: GitHubRepoContextRequest,
    _: None = Depends(rate_limit_by_ip),
):
    started_at = time.monotonic()

    try:
        payload = analyze_public_github_repo(req.repo_url)
    except InvalidGitHubRepoUrl as exc:
        _log_repo_analyze_outcome(
            outcome="invalid_url",
            repo_url=req.repo_url,
            started_at=started_at,
            status_code=400,
            error_message=str(exc),
        )
        raise HTTPException(status_code=400, detail="Invalid GitHub repository URL.") from exc
    except GitHubRepoAnalysisError as exc:
        outcome = "not_found" if exc.status_code == 404 else "upstream_error"
        _log_repo_analyze_outcome(
            outcome=outcome,
            repo_url=req.repo_url,
            started_at=started_at,
            status_code=exc.status_code,
            error_message=str(exc),
        )
        raise HTTPException(
            status_code=exc.status_code, detail="GitHub repository analysis failed."
        ) from exc
    except Exception as exc:
        logger.exception("github repo analysis failed")
        _log_repo_analyze_outcome(
            outcome="internal_error",
            repo_url=req.repo_url,
            started_at=started_at,
            status_code=500,
            error_message=str(exc),
        )
        raise HTTPException(status_code=500, detail="An internal error occurred.") from exc

    _log_repo_analyze_outcome(
        outcome="ok",
        repo_url=req.repo_url,
        started_at=started_at,
        repo_full_name=payload.get("repo_full_name") if isinstance(payload, dict) else None,
        status_code=200,
    )
    return GitHubRepoContextPayload.model_validate(payload)


def _references(req: AuthorRequest) -> list[str]:
    refs = []
    if req.project_notes.strip():
        refs.append(compact(req.project_notes, 1800))
    if req.repo_context:
        repo = req.repo_context
        summary = (
            (repo.summary_compact or repo.summary)
            if req.repo_context_mode == "compact"
            else repo.summary
        )
        refs.append(compact(f"{repo.repo_full_name} — {summary}", 1200))
        if req.repo_context_mode == "full":
            refs.extend(compact(f, 260) for f in repo.highlights[:3] if f.strip())
    if req.enable_context_retrieval:
        ctx = _get_compiler().context_strategist.process(req.description, expand_with_llm=False)
        # Never include host file paths, unrelated metadata or the entire local index.
        refs.extend(
            compact(s["content"], 700) for s in ctx.get("snippets", [])[:3] if s.get("content")
        )
    return refs


def _generate(req: AuthorRequest, kind: Kind) -> dict:
    team = isinstance(req, AgentGenRequest) and req.multi_agent
    options = {"include_example_code": req.include_example_code}
    if kind == "agent":
        options["multi_agent"] = team
    extra = {}
    if req.engine is None:
        compiler = _get_compiler()
        method = compiler.generate_agent if kind == "agent" else compiler.generate_skill
        content = method(
            req.description,
            **options,
            repo_context=req.repo_context.model_dump() if req.repo_context else None,
            repo_context_mode=req.repo_context_mode,
            enable_context_retrieval=req.enable_context_retrieval,
        )
        if kind == "skill" and not req.include_example_code:
            content = _sanitize_skill_definition_plain(content)
    else:
        plan = make_plan(
            kind,
            req.description,
            lang=req.language,
            profile=req.profile,
            trigger=req.trigger,
            exclude=req.exclude,
            acceptance=req.acceptance,
            name=req.name,
            edit=req.allow_edits,
        )
        refs = _references(req)
        brief = model_brief(plan, team, example=req.include_example_code)
        all_text = brief + "\n" + "\n".join(refs)
        if req.engine == "local":
            check_input(all_text)
            content = render(plan, team=team, example=req.include_example_code, references=refs)
        else:
            reserve_model_calls(all_text)
            worker = _get_compiler().worker
            usage: dict = {}
            try:
                content = worker.author_instructions(
                    brief,
                    references=refs,
                    model=req.model,
                    usage=usage,
                )
            except Exception as error:
                if isinstance(error, TimeoutError) or "timed out" in str(error).lower():
                    raise HTTPException(
                        504, "Generation timed out. Check the provider before retrying."
                    ) from None
                raise HTTPException(
                    502, "No complete draft returned. Try the local engine or another model."
                ) from None
        if not isinstance(content, str) or not content.strip():
            raise HTTPException(502, "No usable draft returned.")
        check_input(content, check_injection=False)
        extra["authoring"] = report(
            plan,
            content,
            team=team,
            model=req.model,
            profile=req.profile,
            reference_count=len(refs),
            usage=usage if req.engine == "model" else None,
            example=req.include_example_code,
        )
    _raise_if_generator_error_artifact(content, kind=kind)
    if kind == "agent":
        inspection = inspect_agent_example_code(
            content, multi_agent=team, requested=req.include_example_code
        )
        return dict(system_prompt=content, **inspection.__dict__, **extra)
    inspection = inspect_skill_example_code(content, requested=req.include_example_code)
    return dict(skill_definition=content, **inspection.__dict__, **extra)


async def _run(req: AuthorRequest, kind: Kind):
    try:
        return await anyio.to_thread.run_sync(_generate, req, kind)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("%s generation failed", kind)
        raise HTTPException(status_code=500, detail="An internal error occurred.") from exc


@router.post(
    "/skills-generator/generate", response_model=SkillGenResponse, response_model_exclude_unset=True
)
async def generate_skill_endpoint(req: SkillGenRequest, _: None = Depends(rate_limit_by_ip)):
    return await _run(req, "skill")


@router.post(
    "/agent-generator/generate", response_model=AgentGenResponse, response_model_exclude_unset=True
)
async def generate_agent_endpoint(req: AgentGenRequest, _: None = Depends(rate_limit_by_ip)):
    return await _run(req, "agent")
