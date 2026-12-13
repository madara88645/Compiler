from __future__ import annotations

import time
import functools
import uuid
import anyio
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from api.auth import rate_limit_by_ip, verify_api_key_if_required
from api.live import reserve_model_calls
from app.llm.connections import provider_id, supported_model
from app.llm.inference import ModelError
from pydantic import BaseModel, Field, field_validator

from api.shared import (
    _get_compiler,
    forced_minimal_expanded_prompt,
    is_meta_leaked,
    logger,
    resolve_mode,
    safety_refusal_prompt_fields,
)
from app.compile_export import render_compile_export
from app.compiler import (
    HEURISTIC_VERSION,
    HEURISTIC2_VERSION,
    compile_text,
    compile_text_v2,
    generate_trace,
    merge_policy_from_critique,
    optimize_ir,
)
from app.heuristics.handlers.safety import SafetyHandler
from app.emitters import (
    emit_expanded_prompt,
    emit_expanded_prompt_v2,
    emit_plan,
    emit_plan_v2,
    emit_system_prompt,
    emit_system_prompt_v2,
    emit_user_prompt,
    emit_user_prompt_v2,
)
from app.llm_engine.schemas import QualityReport
from app.models_v2 import DiagnosticItem, IRv2
from app.optimizer.language_costs import (
    DEFAULT_OPENROUTER_MODEL,
    DEFAULT_PROVIDER,
    detect_language,
    estimate_prompt_cost,
)
from app.optimizer.critic import CriticAgent
from app.optimizer.fidelity import apply_fidelity_guard
from app.optimizer.model_catalog import canonical_model_id
from app.token_optimizer import optimize_text
from app.optimizer.postprocess import strip_wrapper_labels
from app.readiness.analyzer import analyze_readiness
from app.readiness.language_guard import output_language_mismatch
from app.readiness.markdown import report_to_markdown
from app.validator import validate_prompt

router = APIRouter(tags=["compile"])

_MAX_PROMPT_CHARS = 20_000
_FAST_WORKER_MAX_ATTEMPTS = 2


class ValidateRequest(BaseModel):
    model: str | None = Field(default=None, min_length=1, max_length=120)
    offline_only: bool = Field(
        default=False, description="Use server rules without a model request"
    )
    text: str = Field(default="", max_length=_MAX_PROMPT_CHARS)
    include_suggestions: bool = Field(default=True, description="Include improvement suggestions")
    include_strengths: bool = Field(default=True, description="Include identified strengths")


class CompileRequest(BaseModel):
    model: str | None = Field(default=None, min_length=1, max_length=120)
    text: str = Field(default="", max_length=_MAX_PROMPT_CHARS)
    diagnostics: bool = False
    trace: bool = False
    v2: bool = True
    render_v2_prompts: bool = False
    enable_context_retrieval: bool = False
    record_analytics: bool = False
    user_level: str = Field(default="intermediate", max_length=100)
    task_type: str = Field(default="general", max_length=100)
    tags: Optional[List[str]] = Field(default=None, max_length=50)
    mode: Optional[str] = Field(
        default=None,
        max_length=40,
        description='Optional prompt compiler mode, e.g. "conservative" or "default".',
    )

    @field_validator("tags")
    @classmethod
    def _validate_tags(cls, tags: Optional[List[str]]) -> Optional[List[str]]:
        if tags is None:
            return None
        normalized = [tag.strip() for tag in tags if tag and tag.strip()]
        if any(len(t) > 100 for t in normalized):
            raise ValueError("Tag length must not exceed 100 characters")
        return normalized[:20]


class CompileResponse(BaseModel):
    ir: dict
    ir_v2: dict | None = None
    system_prompt: str
    user_prompt: str
    plan: str
    expanded_prompt: str
    system_prompt_v2: str | None = None
    user_prompt_v2: str | None = None
    plan_v2: str | None = None
    expanded_prompt_v2: str | None = None
    processing_ms: int
    request_id: str
    heuristic_version: str
    heuristic2_version: str | None = None
    trace: list[str] | None = None
    critique: dict | None = None
    readiness: dict | None = None
    readiness_markdown: str = ""


class CompileExportResponse(BaseModel):
    markdown: str
    json_payload: dict = Field(serialization_alias="json")
    filename: str


class OptimizeRequest(BaseModel):
    text: str = Field(default="", max_length=_MAX_PROMPT_CHARS)
    max_chars: Optional[int] = Field(default=None, ge=1, le=_MAX_PROMPT_CHARS)
    max_tokens: Optional[int] = Field(default=None, ge=1, le=8_000)
    token_ratio: float = Field(default=4.0, gt=0, le=20.0)
    provider: Literal["openrouter", "local", "connected"] = DEFAULT_PROVIDER
    model: Optional[str] = Field(default=None, max_length=120)
    include_english: bool = False
    # Setting this separately from the planning target opts in to a metered call
    # on a specific model. Legacy clients may still use the configured worker.
    optimizer_model: Optional[str] = Field(default=None, max_length=120)


class OptimizeResponse(BaseModel):
    text: str
    before_chars: int
    after_chars: int
    before_tokens: int
    after_tokens: int
    saved_percent: float
    passes: int
    met_max_chars: bool
    met_max_tokens: bool
    met_budget: bool
    changed: bool
    provider: str
    model: str
    source_language: str
    tokenizer_method: str
    estimated_input_cost_usd: float
    estimated_output_cost_usd: float
    estimated_savings_usd: float
    english_variant: str
    english_variant_tokens: int
    english_variant_cost_usd: float
    warnings: list[str]
    optimizer_call_usage: dict | None = None
    # Estimate provenance and runtime usage are additive fields.  The original
    # numeric cost fields remain for clients that have not migrated yet.
    pricing_known: bool = True
    pricing_source: str | None = None
    pricing_verified_at: str | None = None
    tokenizer_name: str | None = None
    token_count_is_estimate: bool = True
    context_length: int | None = None
    estimated_optimized_input_cost_usd: float = 0.0
    optimizer_model: str = DEFAULT_OPENROUTER_MODEL
    actual_input_tokens: int | None = None
    actual_output_tokens: int | None = None
    actual_cost_usd: float | None = None
    estimated_actual_cost_usd: float | None = None
    optimizer_provider: str = DEFAULT_PROVIDER
    english_optimizer_call_usage: dict | None = None


def _safe_worker_text(worker_res, field_name: str) -> str:
    value = getattr(worker_res, field_name, "")
    if not isinstance(value, str):
        return ""
    return value if field_name == "plan" or not is_meta_leaked(value) else ""


def _usage_token_count(usage: dict | None, *keys: str) -> int | None:
    """Read provider usage defensively without inventing missing token counts."""

    if not isinstance(usage, dict):
        return None
    for key in keys:
        value = usage.get(key)
        if isinstance(value, bool):
            continue
        try:
            parsed = int(value)
        except (TypeError, ValueError):
            continue
        if parsed >= 0:
            return parsed
    return None


def _actual_usage_cost(
    usage: dict | None,
    *,
    provider: str,
    model: str,
) -> tuple[int | None, int | None, float | None, float | None]:
    """Separate provider-reported cost from a catalog-based cost estimate."""

    input_tokens = _usage_token_count(usage, "prompt_tokens", "input_tokens")
    output_tokens = _usage_token_count(usage, "completion_tokens", "output_tokens")
    reported_cost = None
    if isinstance(usage, dict):
        for key in ("cost", "cost_usd", "total_cost"):
            value = usage.get(key)
            if isinstance(value, (int, float)) and not isinstance(value, bool) and value >= 0:
                reported_cost = float(value)
                break
    if input_tokens is None or output_tokens is None:
        return input_tokens, output_tokens, reported_cost, None

    input_cost = estimate_prompt_cost(
        "", provider=provider, model=model, direction="input", token_count_override=input_tokens
    )
    output_cost = estimate_prompt_cost(
        "", provider=provider, model=model, direction="output", token_count_override=output_tokens
    )
    if not input_cost.pricing_known or not output_cost.pricing_known:
        return input_tokens, output_tokens, reported_cost, None
    estimated_cost = round(input_cost.estimated_cost_usd + output_cost.estimated_cost_usd, 10)
    return input_tokens, output_tokens, reported_cost, estimated_cost


def _serialize_readiness(text: str, ir2: IRv2 | None) -> tuple[dict, str]:
    report = analyze_readiness(text, ir2)
    return report.model_dump(), report_to_markdown(report)


def _export_prompt_fields(compiled: CompileResponse) -> tuple[str, str, str]:
    """Prefer v2 prompt fields so export matches CLI and web tab content."""
    return (
        compiled.system_prompt_v2 or compiled.system_prompt,
        compiled.user_prompt_v2 or compiled.user_prompt,
        compiled.plan_v2 or compiled.plan,
    )


def _warning_for_fast_fallback(reason: str) -> DiagnosticItem:
    return DiagnosticItem(
        severity="warning",
        message=f"Running in offline/heuristic mode. Fast compiler worker issue: {reason}",
        suggestion="Retry after checking the worker API key, network, or model response shape.",
        category="system",
    )


def _coerce_fast_ir(text: str, worker_res, fallback_reason: str | None = None) -> tuple[IRv2, bool]:
    candidate = getattr(worker_res, "ir", None) if worker_res is not None else None

    if isinstance(candidate, IRv2):
        ir2 = candidate
        used_fallback = False
    else:
        raw_ir = None
        if isinstance(candidate, dict):
            raw_ir = candidate
        elif hasattr(candidate, "model_dump"):
            try:
                raw_ir = candidate.model_dump()
            except Exception as exc:
                fallback_reason = fallback_reason or f"IR serialization failed: {exc}"

        if isinstance(raw_ir, dict) and raw_ir:
            try:
                ir2 = IRv2.model_validate(raw_ir)
                used_fallback = False
            except Exception as exc:
                fallback_reason = fallback_reason or f"IR validation failed: {exc}"
                ir2 = compile_text_v2(text, offline_only=True)
                used_fallback = True
        else:
            fallback_reason = fallback_reason or "worker result was empty or missing ir"
            ir2 = compile_text_v2(text, offline_only=True)
            used_fallback = True

    if used_fallback:
        ir2.diagnostics.append(_warning_for_fast_fallback(fallback_reason or "unknown error"))

    return ir2, used_fallback


def _validate_worker_ir(worker_res) -> tuple[bool, str | None]:
    candidate = getattr(worker_res, "ir", None) if worker_res is not None else None
    if isinstance(candidate, IRv2):
        return True, None

    raw_ir = None
    if isinstance(candidate, dict):
        raw_ir = candidate
    elif hasattr(candidate, "model_dump"):
        try:
            raw_ir = candidate.model_dump()
        except Exception as exc:
            return False, f"IR serialization failed: {exc}"

    if not raw_ir:
        return False, "worker result was empty or missing ir"

    try:
        IRv2.model_validate(raw_ir)
    except Exception as exc:
        return False, f"IR validation failed: {exc}"

    return True, None


async def _run_fast_worker_with_retry(
    compiler, text: str, mode: str
) -> tuple[object | None, str | None]:
    fallback_reason = None

    for attempt in range(1, _FAST_WORKER_MAX_ATTEMPTS + 1):
        try:
            res = await anyio.to_thread.run_sync(
                functools.partial(compiler.worker.process, text, mode=mode)
            )
        except Exception as exc:
            fallback_reason = f"{type(exc).__name__}: {exc}"
            logger.warning(
                "compile_fast worker attempt failed",
                exc_info=True,
                extra={
                    "mode": mode,
                    "text_length": len(text),
                    "attempt": attempt,
                    "max_attempts": _FAST_WORKER_MAX_ATTEMPTS,
                },
            )
            continue

        usable, reason = _validate_worker_ir(res)
        if usable:
            return res, None

        fallback_reason = reason or "worker result was empty or missing ir"
        logger.warning(
            "compile_fast worker returned unusable IR",
            extra={
                "mode": mode,
                "text_length": len(text),
                "attempt": attempt,
                "max_attempts": _FAST_WORKER_MAX_ATTEMPTS,
                "fallback_reason": fallback_reason,
            },
        )

    return None, fallback_reason


def _fast_compile_payload(
    req: CompileRequest,
    worker_res,
    mode: str,
    start: float,
    fallback_reason: str | None = None,
    request_id: str | None = None,
) -> tuple[dict, bool]:
    ir2, used_fallback = _coerce_fast_ir(req.text, worker_res, fallback_reason)

    system_prompt = _safe_worker_text(worker_res, "system_prompt") or emit_system_prompt_v2(ir2)
    user_prompt = _safe_worker_text(worker_res, "user_prompt") or emit_user_prompt_v2(ir2)
    plan = _safe_worker_text(worker_res, "plan") or emit_plan_v2(ir2)
    optimized_content = _safe_worker_text(worker_res, "optimized_content")

    forced_expanded = None
    if mode != "default":
        forced_expanded = forced_minimal_expanded_prompt(req.text, ir2, req.diagnostics)

    expanded_prompt = (
        forced_expanded
        or optimized_content
        or emit_expanded_prompt_v2(ir2, diagnostics=req.diagnostics)
    )
    ir_dump = ir2.model_dump()
    readiness, readiness_markdown = _serialize_readiness(req.text, ir2)

    return (
        {
            "ir": ir_dump,
            "ir_v2": ir_dump,
            "system_prompt": system_prompt,
            "user_prompt": user_prompt,
            "plan": plan,
            "expanded_prompt": expanded_prompt,
            "system_prompt_v2": system_prompt,
            "user_prompt_v2": user_prompt,
            "plan_v2": plan,
            "expanded_prompt_v2": expanded_prompt,
            "processing_ms": int((time.time() - start) * 1000),
            "request_id": request_id or ("fast_" + uuid.uuid4().hex[:12]),
            "heuristic_version": "v2-fast",
            "heuristic2_version": "v2-fast",
            "trace": [],
            "critique": None,
            "readiness": readiness,
            "readiness_markdown": readiness_markdown,
        },
        used_fallback,
    )


def _build_offline_quality_report(req: ValidateRequest) -> QualityReport:
    ir2 = compile_text_v2(req.text, offline_only=True)
    validation = validate_prompt(ir2, original_text=req.text)

    # Build paired lists so suggestions[i] always corresponds to weaknesses[i].
    # Issues with no message are skipped; missing suggestions become empty strings.
    weaknesses = []
    suggestions = []
    for issue in validation.issues:
        if issue.message:
            weaknesses.append(issue.message)
            suggestions.append(issue.suggestion or "")
    category_scores = {
        "clarity": int(round(validation.score.clarity)),
        "specificity": int(round(validation.score.specificity)),
        "completeness": int(round(validation.score.completeness)),
        "consistency": int(round(validation.score.consistency)),
    }
    strengths = validation.strengths if req.include_strengths else []

    if not strengths and validation.score.total >= 80:
        strengths = ["Prompt is already reasonably clear and usable."]

    if not req.include_suggestions:
        suggestions = []

    if not suggestions and validation.score.total < 80:
        suggestions = ["Add a bit more context, goal detail, and output format guidance."]

    summary = (
        f"Offline validation completed with a score of {int(round(validation.score.total))}/100."
    )

    return QualityReport(
        score=int(round(validation.score.total)),
        category_scores=category_scores,
        strengths=strengths,
        weaknesses=weaknesses,
        suggestions=suggestions,
        summary=summary,
    )


def _selected_model_error(exc: Exception) -> HTTPException:
    # Avoid logging the provider payload on parse errors or presenting a rules
    # result as the work of an explicitly selected model.
    cause = exc.__cause__ or exc
    detail = (
        str(cause)
        if isinstance(cause, ModelError)
        else "The selected model returned no usable result. Check AI connections or try Rules."
    )
    return HTTPException(502, detail)


def _compile_response(req: CompileRequest, request: Request) -> CompileResponse:
    t0 = time.time()
    rid = uuid.uuid4().hex[:12]

    if req.model is not None and (not req.v2 or not supported_model(req.model)):
        raise HTTPException(422, "Select an available model with the AI engine.")
    ir = optimize_ir(compile_text(req.text))
    trace_lines = generate_trace(ir) if req.trace else None
    ir2 = compile_text_v2(
        req.text,
        offline_only=not req.v2 or req.model is not None,
        enable_context_retrieval=req.enable_context_retrieval,
    )

    # Scan locally first. A flagged request must not reach the worker or critic.
    heuristic_unsafe = bool(ir2 and (ir2.metadata.get("security") or {}).get("is_safe") is False)
    sys_v2 = user_v2 = plan_v2 = exp_v2 = None
    mode = resolve_mode(req.mode, request)
    used_fallback = False

    if heuristic_unsafe and ir2 is not None:
        ir2.policy.risk_level = "high"
        ir2.policy.data_sensitivity = "sensitive"
        if "security" not in ir2.policy.risk_domains:
            ir2.policy.risk_domains.append("security")
    elif req.v2:
        snippets = ir2.metadata.get("context_snippets") or []
        if req.model:
            reserve_model_calls(
                req.text + "\n" + "\n".join(s["snippet"] for s in snippets), models=(req.model,)
            )
        try:
            compiler = _get_compiler()
            if (
                not req.model
                and getattr(getattr(compiler, "worker", None), "is_configured", True) is False
            ):
                used_fallback = True
                ir2.diagnostics.append(_warning_for_fast_fallback("OpenRouter is not configured"))
            else:
                if req.model:
                    # An explicit choice authorizes one request on this route. No
                    # query expansion, cached reply, separate critic or retry.
                    worker = compiler.worker.for_model(req.model)
                    reference = {"context_snippets": snippets} if snippets else None
                    worker_res = worker.process(req.text, mode=mode, context=reference)
                elif req.enable_context_retrieval:
                    worker_res = compiler.compile(
                        req.text,
                        mode=mode,
                        enable_context_retrieval=True,
                        retrieved_snippets=snippets,
                    )
                else:
                    worker_res = compiler.compile(req.text, mode=mode)
                if getattr(worker_res, "_local_fallback", False) is True:
                    used_fallback = True
                    ir2.diagnostics.append(_warning_for_fast_fallback("Model unavailable"))
                else:
                    ir2, used_fallback = _coerce_fast_ir(req.text, worker_res)
                    # Never take a source citation from the model or mutate a cached IR.
                    ir2 = ir2.model_copy(deep=True)
                    ir2.metadata.pop("context_snippets", None)
                    if req.enable_context_retrieval:
                        ir2.metadata["context_snippets"] = snippets
                if used_fallback:
                    if req.model:
                        raise ValueError("No usable model result")
                    logger.warning(
                        "LLM compile returned unusable IR; falling back to local v2 heuristics",
                        extra={"mode": mode, "text_length": len(req.text), "request_id": rid},
                    )

                sys_v2 = _safe_worker_text(worker_res, "system_prompt") or sys_v2
                user_v2 = _safe_worker_text(worker_res, "user_prompt") or user_v2
                plan_v2 = _safe_worker_text(worker_res, "plan") or plan_v2
                exp_v2 = _safe_worker_text(worker_res, "optimized_content") or exp_v2
        except Exception as exc:
            if req.model:
                raise _selected_model_error(exc) from None
            used_fallback = True
            logger.warning(
                "LLM compile failed; falling back to local v2 heuristics",
                exc_info=exc,
                extra={"request_id": rid, "mode": mode, "text_length": len(req.text)},
            )

    if used_fallback and ir2 is not None:
        # Keep fallback responses internally consistent: once the worker IR is
        # unusable, render the prompt fields from the local fallback IR instead
        # of returning blank v2 fields or mixing them with stale worker output.
        sys_v2 = emit_system_prompt_v2(ir2)
        user_v2 = emit_user_prompt_v2(ir2)
        plan_v2 = emit_plan_v2(ir2)
        exp_v2 = emit_expanded_prompt_v2(ir2, diagnostics=req.diagnostics)

    forced_expanded = None
    if mode != "default":
        forced_expanded = forced_minimal_expanded_prompt(req.text, ir2, req.diagnostics)
        if forced_expanded:
            exp_v2 = forced_expanded

    if req.render_v2_prompts and ir2 is not None:
        # Callers opting into rendered v2 prompts expect output derived from the
        # current local IR, not stale worker-supplied prompt text.
        sys_v2 = emit_system_prompt_v2(ir2)
        user_v2 = emit_user_prompt_v2(ir2)
        plan_v2 = emit_plan_v2(ir2)
        exp_v2 = forced_expanded or emit_expanded_prompt_v2(ir2, diagnostics=req.diagnostics)

    if ir2 is not None and output_language_mismatch(
        req.text, " ".join(filter(None, [sys_v2, user_v2, exp_v2]))
    ):
        sys_v2 = emit_system_prompt_v2(ir2)
        user_v2 = emit_user_prompt_v2(ir2)
        plan_v2 = emit_plan_v2(ir2)
        exp_v2 = emit_expanded_prompt_v2(ir2, diagnostics=req.diagnostics)

    critique_result = None
    if sys_v2 and req.v2 and not req.model and not used_fallback and not heuristic_unsafe:
        try:
            critic = CriticAgent()
            context_str = ""
            if ir2 and ir2.metadata.get("context_snippets"):
                snippets = ir2.metadata["context_snippets"]
                context_str = "\n\n".join(
                    [
                        f"--- File: {item.get('path')} ---\n{item.get('snippet', '')}"
                        for item in snippets
                    ]
                )
            critique_result = critic.critique(
                user_request=req.text,
                system_prompt=sys_v2,
                context=context_str,
            ).model_dump()

            # Merge critique verdict into policy (#700)
            if ir2:
                merge_policy_from_critique(ir2, critique_result)

        except Exception:
            logger.warning(
                "Critique generation skipped",
                exc_info=True,
                extra={"request_id": rid},
            )

    readiness, readiness_markdown = _serialize_readiness(req.text, ir2)
    elapsed = int((time.time() - t0) * 1000)

    # Block compilation ONLY when the safety scan flags the input as unsafe
    # (prompt injection / secret exfiltration detected by SafetyHandler, see #712).
    # A quality REJECT from the critique is advisory feedback and must NOT empty the
    # output — it is surfaced via the `critique` field instead (see #716).
    security_meta = {}
    if ir2 and isinstance(getattr(ir2, "metadata", None), dict):
        security_meta = ir2.metadata.get("security") or {}
    if not security_meta and isinstance(getattr(ir, "metadata", None), dict):
        security_meta = ir.metadata.get("security") or {}

    if security_meta.get("is_safe") is False:
        logger.warning(
            "Unsafe input blocked - returning safety refusal payload",
            extra={"request_id": rid},
        )
        return CompileResponse(
            ir=ir.model_dump(),
            ir_v2=(ir2.model_dump() if ir2 else None),
            **safety_refusal_prompt_fields(),
            processing_ms=elapsed,
            request_id=rid,
            heuristic_version=HEURISTIC_VERSION,
            heuristic2_version=(HEURISTIC2_VERSION if ir2 else None),
            trace=trace_lines,
            critique=critique_result,
            readiness=readiness,
            readiness_markdown=readiness_markdown,
        )

    return CompileResponse(
        ir=ir.model_dump(),
        ir_v2=(ir2.model_dump() if ir2 else None),
        system_prompt=emit_system_prompt(ir),
        user_prompt=emit_user_prompt(ir),
        plan=emit_plan(ir),
        expanded_prompt=emit_expanded_prompt(
            ir,
            diagnostics=req.diagnostics,
            conservative=(mode != "default"),
        ),
        system_prompt_v2=sys_v2,
        user_prompt_v2=user_v2,
        plan_v2=plan_v2,
        expanded_prompt_v2=exp_v2,
        processing_ms=elapsed,
        request_id=rid,
        heuristic_version=HEURISTIC_VERSION,
        heuristic2_version=(HEURISTIC2_VERSION if ir2 else None),
        trace=trace_lines,
        critique=critique_result,
        readiness=readiness,
        readiness_markdown=readiness_markdown,
    )


@router.post("/compile", response_model=CompileResponse)
def compile_endpoint(
    req: CompileRequest,
    request: Request,
    _: None = Depends(rate_limit_by_ip),
):
    return _compile_response(req, request)


@router.post("/compile/export", response_model=CompileExportResponse)
def compile_export_endpoint(
    req: CompileRequest,
    request: Request,
    _: None = Depends(rate_limit_by_ip),
):
    compiled = _compile_response(req, request)
    system_prompt, user_prompt, plan = _export_prompt_fields(compiled)
    return CompileExportResponse(
        markdown=render_compile_export(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            plan=plan,
            readiness_markdown=compiled.readiness_markdown,
        ),
        json_payload=compiled.model_dump(mode="json"),
        filename=f"prompt-compile-{compiled.request_id}.md",
    )


@router.post("/compile/fast", response_model=CompileResponse)
async def compile_fast(
    req: CompileRequest,
    request: Request,
    response: Response,
    _: None = Depends(rate_limit_by_ip),
):
    start = time.time()
    if req.model:
        return await anyio.to_thread.run_sync(_compile_response, req, request)
    rid = "fast_" + uuid.uuid4().hex[:12]
    response.headers["X-Request-Id"] = rid
    compiler = _get_compiler()
    phase = "init"

    try:
        phase = "resolve_mode"
        mode = resolve_mode(req.mode, request)
        cache_key = (req.text, mode)
        cache_hit = cache_key in compiler.cache
        fallback_reason = None
        if cache_hit:
            phase = "cache_lookup"
            res = compiler.cache[cache_key]
        else:
            phase = "worker_call"
            res, fallback_reason = await _run_fast_worker_with_retry(compiler, req.text, mode)

        phase = "payload_build"
        payload, used_fallback = _fast_compile_payload(
            req, res, mode, start, fallback_reason, request_id=rid
        )
        if not cache_hit and not used_fallback:
            compiler.cache[cache_key] = res
        elif cache_hit and used_fallback:
            compiler.cache.pop(cache_key, None)
        return payload
    except Exception as exc:
        logger.exception(
            "compile_fast failed",
            extra={"request_id": rid, "phase": phase, "text_length": len(req.text)},
        )
        raise HTTPException(status_code=500, detail="An internal error occurred.") from exc


@router.post("/validate", response_model=QualityReport)
def validate_endpoint(
    req: ValidateRequest,
    _: None = Depends(rate_limit_by_ip),
):
    if req.model:
        if req.offline_only or not supported_model(req.model):
            raise HTTPException(422, "Select an available model with the AI engine.")
        reserve_model_calls(req.text, models=(req.model,))
    try:
        if req.offline_only:
            report = _build_offline_quality_report(req)
        else:
            try:
                compiler = _get_compiler()
                worker = compiler.worker.for_model(req.model) if req.model else compiler.worker
                report = worker.analyze_prompt(req.text)
            except Exception as exc:
                if req.model:
                    raise _selected_model_error(exc) from None
                logger.warning(
                    "validate endpoint falling back to offline analysis",
                    exc_info=True,
                    extra={"text_length": len(req.text)},
                )
                report = _build_offline_quality_report(req)

        safety = SafetyHandler()
        pii = safety._scan_pii(req.text)
        unsafe = safety._scan_unsafe_content(req.text)
        guardrail = safety._check_guardrails(req.text)

        safety_issues = []
        if pii:
            safety_issues.extend([f"PII Detected: {entry['type']}" for entry in pii])
        if unsafe:
            safety_issues.extend([f"Unsafe Content: '{entry}'" for entry in unsafe])
        if guardrail and guardrail.severity != "info":
            safety_issues.append(f"Guardrail: {guardrail.message}")

        if safety_issues:
            # Prepend matching empty suggestions so indexes stay aligned
            report.suggestions = [""] * len(safety_issues) + report.suggestions
            report.weaknesses = safety_issues + report.weaknesses
            report.score = max(0, report.score - (len(safety_issues) * 10))
            report.category_scores["safety"] = max(0, 100 - (len(safety_issues) * 30))

        if not req.include_strengths:
            report.strengths = []

        # Ensure weaknesses and suggestions are always the same length so
        # the frontend can safely map suggestions[i] to weaknesses[i].
        w_len = len(report.weaknesses)
        s_len = len(report.suggestions)
        if w_len > s_len:
            report.suggestions.extend([""] * (w_len - s_len))
        elif s_len > w_len:
            report.suggestions = report.suggestions[:w_len]

        # Padding must not resurrect suggestions the caller opted out of.
        if not req.include_suggestions:
            report.suggestions = []

        return report
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("validate endpoint failed")
        raise HTTPException(status_code=500, detail="An internal error occurred.") from exc


@router.post(
    "/optimize", response_model=OptimizeResponse, dependencies=[Depends(verify_api_key_if_required)]
)
async def optimize_endpoint(
    req: OptimizeRequest,
    _: None = Depends(rate_limit_by_ip),
):
    if not req.text.strip():
        raise HTTPException(422, "Enter a prompt to optimize.")
    call_options = {}
    if req.provider == "connected" and not req.optimizer_model:
        raise HTTPException(422, "Select an optimizer model.")
    if req.optimizer_model is not None:
        expected = "connected" if "::" in req.optimizer_model else "openrouter"
        if req.provider != expected or not supported_model(req.optimizer_model):
            raise HTTPException(422, "Choose an available model for optimization.")
        reserve_model_calls(
            req.text,
            units=2 if req.include_english and detect_language(req.text) != "en" else 1,
            models=(req.optimizer_model,),
        )
        call_options["model_override"] = req.optimizer_model
    compiler = _get_compiler() if req.provider != "local" else None

    try:
        worker_model = req.optimizer_model or (
            getattr(compiler.worker, "model", None) if compiler else None
        )
        optimizer_model = (
            worker_model if isinstance(worker_model, str) and worker_model.strip() else None
        ) or DEFAULT_OPENROUTER_MODEL
        model = req.model or optimizer_model or DEFAULT_OPENROUTER_MODEL
        provider = (req.provider or DEFAULT_PROVIDER).strip().lower()
        if provider == "local":
            raw_result, _local_stats = await anyio.to_thread.run_sync(
                functools.partial(
                    optimize_text,
                    req.text,
                    max_chars=req.max_chars,
                    max_tokens=req.max_tokens,
                    token_ratio=req.token_ratio,
                )
            )
            optimizer_call_usage = None
            optimizer_model = "offline"
            model = req.model or "offline"
            optimizer_provider = "local"
        else:
            raw_result, optimizer_call_usage = await anyio.to_thread.run_sync(
                functools.partial(
                    compiler.worker.optimize_prompt,
                    req.text,
                    **call_options,
                    max_chars=req.max_chars,
                    max_tokens=req.max_tokens,
                )
            )
            optimizer_provider = provider_id(optimizer_model)
            if provider == "connected":
                provider = provider_id(model)
        result = raw_result if optimizer_provider == "local" else strip_wrapper_labels(raw_result)
        result, fidelity_warnings = apply_fidelity_guard(req.text, result)
        source_cost = estimate_prompt_cost(
            req.text, provider=provider, model=model, token_ratio=req.token_ratio
        )
        optimized_cost = estimate_prompt_cost(
            result, provider=provider, model=model, token_ratio=req.token_ratio
        )

        warnings = list(
            dict.fromkeys(source_cost.warnings + optimized_cost.warnings + fidelity_warnings)
        )
        if optimizer_provider == "local":
            warnings.append("Offline local heuristic used; no cloud LLM call was made.")

        if (
            optimizer_provider != "local"
            and req.model
            and canonical_model_id(req.model) != canonical_model_id(optimizer_model)
        ):
            warnings.append(
                f"The estimate targets '{model}', but the configured optimizer call runs on "
                f"'{optimizer_model}'. Select the configured model or treat this as a planning estimate."
            )

        result_language = detect_language(result)
        if (
            source_cost.source_language not in ("unknown", "")
            and result_language not in ("unknown", "")
            and result_language != source_cost.source_language
        ):
            warnings.append(
                f"Optimized output language differs from input "
                f"({source_cost.source_language} → {result_language}); review before using."
            )

        if optimized_cost.tokens > source_cost.tokens > 0:
            warnings.append(
                "Optimized output uses more tokens than the input; consider keeping the original."
            )

        english_variant = ""
        english_variant_tokens = 0
        english_variant_cost_usd = 0.0
        english_optimizer_call_usage = None

        if req.include_english and source_cost.source_language != "en":
            warnings.append("Translation can change nuance; review before using.")
            if optimizer_provider == "local":
                warnings.append("English compact suggestion is unavailable in offline mode.")
            else:
                try:
                    english_variant, english_optimizer_call_usage = await anyio.to_thread.run_sync(
                        functools.partial(
                            compiler.worker.optimize_prompt_english_variant,
                            req.text,
                            **call_options,
                            max_chars=req.max_chars,
                            max_tokens=req.max_tokens,
                        )
                    )
                except Exception as exc:
                    logger.debug("English optimizer variant skipped: %s", exc)
                    english_variant = ""
                    warnings.append(
                        "English compact suggestion unavailable; the secondary optimizer call failed."
                    )

                english_variant = strip_wrapper_labels(english_variant)
                english_variant, english_fidelity_warnings = apply_fidelity_guard(
                    req.text, english_variant, empty_on_failure=True
                )
                warnings = list(dict.fromkeys(warnings + english_fidelity_warnings))

                if english_variant:
                    english_cost = estimate_prompt_cost(
                        english_variant,
                        provider=provider,
                        model=model,
                        token_ratio=req.token_ratio,
                    )
                    english_variant_tokens = english_cost.tokens
                    english_variant_cost_usd = english_cost.estimated_cost_usd
                    warnings = list(dict.fromkeys(warnings + english_cost.warnings))

        before_len = len(req.text)
        after_len = len(result)
        saved_percent = (
            round(((source_cost.tokens - optimized_cost.tokens) / source_cost.tokens) * 100, 1)
            if source_cost.tokens
            else 0.0
        )
        estimated_savings = round(
            source_cost.estimated_cost_usd - optimized_cost.estimated_cost_usd, 10
        )
        actual_input_tokens, actual_output_tokens, actual_cost_usd, estimated_actual_cost_usd = (
            _actual_usage_cost(
                optimizer_call_usage,
                provider=optimizer_provider,
                model=optimizer_model,
            )
        )

        return OptimizeResponse(
            text=result,
            before_chars=before_len,
            after_chars=after_len,
            before_tokens=source_cost.tokens,
            after_tokens=optimized_cost.tokens,
            saved_percent=saved_percent,
            passes=_local_stats.passes if optimizer_provider == "local" else 1,
            met_max_chars=req.max_chars is None or after_len <= req.max_chars,
            met_max_tokens=req.max_tokens is None or optimized_cost.tokens <= req.max_tokens,
            met_budget=(req.max_chars is None or after_len <= req.max_chars)
            and (req.max_tokens is None or optimized_cost.tokens <= req.max_tokens),
            changed=(result != req.text),
            provider=provider,
            model=model,
            source_language=source_cost.source_language,
            tokenizer_method=source_cost.tokenizer_method,
            estimated_input_cost_usd=source_cost.estimated_cost_usd,
            estimated_output_cost_usd=optimized_cost.estimated_cost_usd,
            estimated_savings_usd=estimated_savings,
            estimated_optimized_input_cost_usd=optimized_cost.estimated_cost_usd,
            english_variant=english_variant,
            english_variant_tokens=english_variant_tokens,
            english_variant_cost_usd=english_variant_cost_usd,
            warnings=warnings,
            optimizer_call_usage=optimizer_call_usage,
            pricing_known=source_cost.pricing_known,
            pricing_source=source_cost.pricing_source,
            pricing_verified_at=source_cost.pricing_verified_at,
            tokenizer_name=source_cost.tokenizer_name,
            token_count_is_estimate=source_cost.token_count_is_estimate,
            context_length=source_cost.context_length,
            optimizer_model=optimizer_model,
            actual_input_tokens=actual_input_tokens,
            actual_output_tokens=actual_output_tokens,
            actual_cost_usd=actual_cost_usd,
            estimated_actual_cost_usd=estimated_actual_cost_usd,
            optimizer_provider=optimizer_provider,
            english_optimizer_call_usage=english_optimizer_call_usage,
        )
    except Exception as exc:
        if req.optimizer_model:
            raise HTTPException(
                502, "No complete optimization returned. Your original text is unchanged."
            ) from None
        logger.exception("optimize endpoint failed")
        raise HTTPException(status_code=500, detail="An internal error occurred.") from exc
