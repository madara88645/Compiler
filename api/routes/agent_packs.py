from __future__ import annotations

from typing import Literal

import anyio
from fastapi import APIRouter, Depends, HTTPException

from api.auth import rate_limit_by_ip
from api.live import check_input, reserve_model_calls
from app.routers.benchmark import SUPPORTED_BENCHMARK_MODELS

from api.shared import _get_compiler, logger
from pydantic import BaseModel

from app.adapters.agent_packs import (
    AGENT_PACK_ADAPTERS,
    AgentPackManifest,
    AgentPackRequest,
    create_download_response,
)
from app.repo_inspect import RepoFacts, derive_repo_context
from app.repo_inspect.claude_md_merge import merge_claude_md

router = APIRouter(tags=["agent-packs"])


async def _build_manifest(req: AgentPackRequest) -> AgentPackManifest:
    brief = "\n".join((req.project_type, req.stack, req.detected_stack or "", req.goal))
    if req.engine == "model":
        if req.model not in SUPPORTED_BENCHMARK_MODELS:
            raise HTTPException(422, "Select an available model.")
        reserve_model_calls(brief)
    elif req.model is not None:
        raise HTTPException(422, "A model requires the model engine.")
    elif req.engine == "local":
        check_input(brief)
    # Older MCP clients omit the engine and retain their configured compiler.
    compiler = None if req.engine == "local" else _get_compiler()
    if (
        req.engine is None
        and getattr(getattr(compiler, "worker", None), "is_configured", None) is False
    ):
        compiler = None
    adapter = AGENT_PACK_ADAPTERS["claude"]
    try:
        manifest = await anyio.to_thread.run_sync(adapter.build_manifest, req, compiler)
    except Exception as exc:
        if req.engine == "model":
            raise HTTPException(
                502, "No complete draft returned. Try Rules or another model."
            ) from exc
        raise
    if req.engine == "model":
        check_input("\n".join(f.content for f in manifest.files), check_injection=False)
    return manifest


@router.post("/agent-packs/claude", response_model=AgentPackManifest)
async def build_claude_agent_pack(
    req: AgentPackRequest,
    _: None = Depends(rate_limit_by_ip),
):
    try:
        return await _build_manifest(req)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception(
            "agent pack generation failed", extra={"provider": "claude", "pack_type": req.pack_type}
        )
        raise HTTPException(status_code=500, detail="An internal error occurred.") from exc


@router.post("/agent-packs/claude/download")
async def download_claude_agent_pack(
    req: AgentPackRequest | AgentPackManifest,
    _: None = Depends(rate_limit_by_ip),
):
    try:
        if isinstance(req, AgentPackManifest):
            manifest = req
        else:
            manifest = await _build_manifest(req)
        return await anyio.to_thread.run_sync(create_download_response, manifest)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception(
            "agent pack download failed", extra={"provider": "claude", "pack_type": req.pack_type}
        )
        raise HTTPException(status_code=500, detail="An internal error occurred.") from exc


class RepoPlanRequest(BaseModel):
    pack_type: str
    goal: str
    risk_mode: str = "balanced"
    project_type: str = "repository"
    repo_facts: RepoFacts
    engine: Literal["local", "model"] | None = None
    model: str | None = None


def _diff_action(existing: dict[str, str], path: str, content: str) -> str:
    if path not in existing:
        return "create"
    return "identical" if existing[path] == content else "overwrite"


@router.post("/agent-packs/claude/repo-plan")
async def repo_plan_claude_agent_pack(
    req: RepoPlanRequest,
    _: None = Depends(rate_limit_by_ip),
):
    """Generate a repo-aware Claude pack and diff it against the client's existing files.

    Pure: derives context from the supplied repo facts, generates the manifest, and returns
    the file plan (create/overwrite/identical). Never touches the filesystem — the MCP client
    owns all local I/O.
    """
    try:
        ctx = derive_repo_context(req.repo_facts)
        pack_req = AgentPackRequest(
            project_type=req.project_type,
            stack=ctx.stack_summary() or "unspecified",
            goal=req.goal,
            pack_type=req.pack_type,
            risk_mode=req.risk_mode,
            detected_commands=ctx.command_map() or None,
            detected_stack=ctx.stack_summary() or None,
            has_existing_claude_md=ctx.has_existing_claude_md,
            engine=req.engine,
            model=req.model,
        )
        manifest = await _build_manifest(pack_req)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception(
            "agent pack repo-plan failed",
            extra={"provider": "claude", "pack_type": req.pack_type},
        )
        raise HTTPException(status_code=500, detail="An internal error occurred.") from exc

    existing = req.repo_facts.files
    data = manifest.model_dump()
    plan: list[dict] = []
    for f in data["files"]:
        path, content = f["path"], f["content"]
        if path == "CLAUDE.md" and "CLAUDE.md" in existing:
            merged = merge_claude_md(existing["CLAUDE.md"], content)
            f["content"] = merged
            plan.append(
                {
                    "path": path,
                    "action": "identical" if merged == existing["CLAUDE.md"] else "merge",
                }
            )
        else:
            plan.append({"path": path, "action": _diff_action(existing, path, content)})
    return {
        "manifest": data,
        "plan": plan,
        "detected": {
            "stack": ctx.stack_summary(),
            "commands": ctx.command_map(),
            "has_existing_claude_md": ctx.has_existing_claude_md,
        },
    }
