from __future__ import annotations
import orjson
import hashlib
import logging
import re
from typing import Any, Dict, List, Tuple
from .models import IR, DEFAULT_ROLE_TR, DEFAULT_ROLE_EN, DEFAULT_ROLE_DEV_TR, DEFAULT_ROLE_DEV_EN
from .models_v2 import IRv2, StepV2, ConstraintV2, DiagnosticItem
from app import get_version
from .plugins import PluginContext, apply_plugins_ir, apply_plugins_ir_v2
from .heuristics import (
    detect_language,
    detect_domain,
    detect_browser_bug_report,
    detect_recency,
    extract_format,
    detect_length_hint,
    extract_style_tone,
    detect_conflicts,
    extract_inputs,
    detect_teaching_intent,
    detect_summary,
    extract_comparison_items,
    extract_variant_count,
    pick_persona,
    detect_risk_flags,
    extract_entities,
    estimate_complexity,
    task_ambiguities,
    generate_clarify_questions,
    detect_code_request,
    detect_pii,
    detect_domain_candidates,
    extract_temporal_flags,
    extract_quantities,
    generate_clarify_questions_struct,
)
from .heuristics import detect_coding_context, detect_live_debug
from .heuristics.handlers.content import ContentHandler
from .heuristics.handlers.risk import RiskHandler
from .heuristics.handlers.teaching import TeachingHandler
from .heuristics.handlers.debug import LiveDebugHandler
from .heuristics.handlers.constraints import ConstraintHandler
from .heuristics.handlers.logic import LogicHandler
from .heuristics.handlers.structure import StructureHandler
from .heuristics.handlers.domain_expert import DomainHandler
from .heuristics.handlers.psycholinguist import PsycholinguistHandler
from .heuristics.handlers.context_suggestions import ContextSuggestionHandler
from .heuristics.security import scan_text
from .heuristics.handlers.safety import SafetyHandler
from .heuristics.handlers.policy import PolicyHandler
from .heuristics.handlers.format_enforcer import FormatEnforcerHandler
from .heuristics.handlers.paradox_resolver import ParadoxResolverHandler
from .heuristics.handlers.deduplicator import DeduplicatorHandler
from .heuristics.handlers.exploration import ExplorationHandler
from .heuristics.handlers.verification import VerificationHandler
from .heuristics.handlers.schema_sanitizer import SchemaSanitizerHandler

logger = logging.getLogger(__name__)


def merge_policy_from_critique(ir2: IRv2, critique: Dict[str, Any]) -> None:
    """
    Add critique quality feedback as diagnostics without escalating security policy.

    The critique evaluates prompt quality (hallucination, constraint violations, logic errors),
    NOT safety. Security policy escalation is driven by SafetyHandler/PolicyHandler via
    ir2.metadata.security.is_safe and policy.risk_level (set by #720).

    This function only adds informational diagnostics about quality concerns.
    """
    if not critique:
        return

    verdict = critique.get("verdict", "").upper()
    issues = critique.get("issues", [])
    score = critique.get("score", 0)

    # Store critique metadata for UI display (informational only)
    ir2.metadata["critique_verdict"] = verdict
    ir2.metadata["critique_score"] = score
    if issues:
        ir2.metadata["critique_issues"] = [
            {
                "type": issue.get("type", ""),
                "description": issue.get("description", ""),
                "severity": issue.get("severity", ""),
            }
            for issue in issues
        ]

    # Add quality diagnostics based on critique verdict
    # DO NOT escalate risk_level or execution_mode - those are driven by SafetyHandler
    if verdict == "REJECT":
        feedback = critique.get(
            "feedback", "The critique identified quality concerns with this prompt."
        )
        ir2.diagnostics.append(
            DiagnosticItem(
                severity="warning",
                message=f"Critique quality check: {verdict}",
                suggestion=feedback,
                category="quality",
            )
        )
    elif verdict == "WARN" or score < 60:
        ir2.diagnostics.append(
            DiagnosticItem(
                severity="info",
                message=f"Critique raised minor concerns (score: {score})",
                suggestion=critique.get("feedback", "Review the critique feedback."),
                category="quality",
            )
        )


GENERIC_GOAL = {
    "tr": "İsteği yerine getir ve faydalı, doğru bir cevap üret.",
    "en": "Satisfy the request and produce a helpful, correct answer.",
}
GENERIC_TASK = {"tr": "İsteği analiz et ve yanıtla.", "en": "Analyze the request and respond."}
RECENCY_CONSTRAINT_TR = "Güncel bilgi gerektirir; cevap üretmeden önce web araştırması yap."
RECENCY_CONSTRAINT_EN = "Requires up-to-date info; perform web research before answering."

# Split on line breaks and real sentence boundaries (.!? followed by
# whitespace) only. The old pattern split on every ";" and ".", which
# fragmented coherent requests ("…on Safari; works on Chrome" became two
# tasks) and broke dotted tokens like "Node.js" / "v2.0".
_SENTENCE_SPLIT_PATTERN = re.compile(r"\n+|(?<=[.!?])\s+")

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


def _is_adversarial(sentence: str) -> bool:
    """Check if a sentence contains adversarial patterns."""
    return bool(_ADVERSARIAL_RE.search(sentence))


def split_sentences(text: str) -> List[str]:
    parts = _SENTENCE_SPLIT_PATTERN.split(text)
    return [cleaned for p in parts if (cleaned := p.strip().rstrip(".!?").strip())]


def extract_goals_tasks(text: str, lang: str) -> Tuple[List[str], List[str]]:
    sentences = split_sentences(text)
    goals: List[str] = []
    tasks: List[str] = []
    for s in sentences:
        if len(s.split()) < 2:
            continue
        # Filter out adversarial text
        if _is_adversarial(s):
            continue
        if len(goals) < 3:
            goals.append(s)
            tasks.append(s)
    if not goals:
        goals = [GENERIC_GOAL[lang]]
    if not tasks:
        tasks = [GENERIC_TASK[lang]]
    return goals, tasks


# Split only on real coordinating conjunctions ("X and Y", "X then Y").
_CONJUNCTION_SPLIT = re.compile(r",?\s+(?:and\s+then|and|then)\s+", re.IGNORECASE)
# A deliberate enumerated list ("X, Y, and Z") additionally splits on its commas.
_LIST_SPLIT = re.compile(r",\s+(?:and\s+|then\s+)?|\s+(?:and|then)\s+", re.IGNORECASE)
_OXFORD_LIST = re.compile(r",\s+(?:and|then)\s+", re.IGNORECASE)


def decompose_task(task: str) -> List[str]:
    """Break a task into ordered sub-steps using only the user's own words.

    Conservative on purpose — it must never mangle a coherent request:
    - a task carrying a quoted payload (an issue, an example) is never split;
    - it splits on "and"/"then", never on a stray semicolon or prose comma;
    - it only splits on commas for a clear enumerated list ("X, Y, and Z").
    One-word fragments are dropped so a noun list collapses instead of producing
    junk steps. It never invents a requirement the user did not state.
    """
    if '"' in task or "“" in task or "”" in task:
        return [task.strip()]
    pattern = _LIST_SPLIT if _OXFORD_LIST.search(task) else _CONJUNCTION_SPLIT
    parts = [p.strip(" .,;") for p in pattern.split(task)]
    parts = [p for p in parts if len(p.split()) >= 2]
    return parts or [task.strip()]


def build_steps(tasks: List[str]) -> List[str]:
    steps: List[str] = []
    for t in tasks:
        for sub in decompose_task(t):
            if len(steps) >= 8:
                return steps
            steps.append(sub)
    return steps


HEURISTIC_VERSION = "v2.0"
HEURISTIC2_VERSION = "v2.0"


def _ensure_plugin_metadata(md: Dict[str, Any]) -> Dict[str, Any]:
    entry = md.get("plugins")
    if not isinstance(entry, dict):
        entry = {"applied": [], "errors": []}
        md["plugins"] = entry
    entry.setdefault("applied", [])
    entry.setdefault("errors", [])
    return entry


def _canonical_constraints(items: List[str]) -> List[str]:
    out: List[str] = []
    seen = set()
    for c in items:
        c2 = c.strip()
        if not c2:
            continue
        low = c2.lower()
        if low in seen:
            continue
        seen.add(low)
        out.append(c2)
    return out


def _compute_signature(ir: IR) -> str:
    # Bolt Optimization: orjson.dumps is significantly faster than json.dumps
    data = orjson.dumps(
        {
            "goals": ir.goals,
            "tasks": ir.tasks,
            "constraints": ir.constraints,
            "domain": ir.domain,
            "persona": ir.persona,
            "language": ir.language,
            "heur_ver": ir.metadata.get("heuristic_version") if ir.metadata else None,
        },
        option=orjson.OPT_SORT_KEYS,
    )
    return hashlib.sha256(data).hexdigest()[:16]


def _mk_id(text: str) -> str:
    return hashlib.sha1(text.strip().lower().encode("utf-8")).hexdigest()[:10]


def compile_text_v2(
    text: str, offline_only: bool = False, enable_context_retrieval: bool = False
) -> IRv2:
    # Reuse v1 heuristics to keep behavior; map to richer IRv2 model
    ir1 = compile_text(text)

    # Typed steps: keep as 'task' for now
    steps_v2: list[StepV2] = [StepV2(type="task", text=s) for s in (ir1.steps or [])]

    ir2 = IRv2(
        language=ir1.language,
        persona=ir1.persona,
        role=ir1.role,
        domain=ir1.domain,
        intents=[],
        goals=ir1.goals,
        tasks=ir1.tasks,
        inputs=ir1.inputs,
        constraints=[],  # Will be populated by ConstraintHandler
        style=ir1.style,
        tone=ir1.tone,
        output_format=ir1.output_format,
        length_hint=ir1.length_hint,
        steps=steps_v2,
        examples=ir1.examples,
        banned=ir1.banned,
        tools=ir1.tools,
        metadata={
            **(ir1.metadata or {}),
            "heuristic2_version": HEURISTIC2_VERSION,
            "ir_version": "2.0",
            "package_version": get_version(),
        },
    )

    # Chain of Responsibility
    handlers = [
        ContentHandler(),
        SafetyHandler(),  # NEW: Offline Safety Guardrails
        RiskHandler(),
        PolicyHandler(),
        TeachingHandler(),
        LiveDebugHandler(),
        ConstraintHandler(),
        LogicHandler(),
        DomainHandler(),
        PsycholinguistHandler(),
        ContextSuggestionHandler(),
        StructureHandler(),
        FormatEnforcerHandler(),
        ParadoxResolverHandler(),
        DeduplicatorHandler(),
        # After Deduplicator so the checklist is built from settled constraints.
        VerificationHandler(),
        ExplorationHandler(),  # last: needs final intents + policy
    ]

    for handler in handlers:
        handler.handle(ir2, ir1)

    # Structure Engine Integration (Process Output)
    # Use StructureHandler to create a high-quality "DeepSpec" formatted prompt
    # storing it in metadata for downstream usage (e.g. offline expanded prompt)
    structure_engine = StructureHandler()
    structured_prompt = structure_engine.process(text)
    ir2.metadata["structured_view"] = structured_prompt

    # -------------------------------------------------------------------------
    # NEW: Schema Generator (Offline Intelligence - gated by offline_only)
    # -------------------------------------------------------------------------
    if not offline_only:
        inferred_schema = structure_engine.infer_schema(text)
        if inferred_schema:
            # Inject as a high-priority constraint
            ir2.constraints.append(
                ConstraintV2(
                    id="schema_enforcement",
                    text=f"Strictly follow this JSON Schema:\n```json\n{inferred_schema}\n```",
                    origin="structure_engine",
                    priority=90,  # Very high priority
                    rationale="User explicitly requested structured fields.",
                )
            )
            # ir2.output_format = "json" # Removed per user feedback
            # Add a diagnostic info tip
            ir2.diagnostics.append(
                DiagnosticItem(
                    severity="info",
                    message="Auto-generated JSON Schema from your request",
                    suggestion="Review the schema in Constraints",
                    category="structure",
                )
            )

    # Run Schema Sanitizer to fix any generated schema types
    SchemaSanitizerHandler().handle(ir2, ir1)

    # Keep retrieval opt-in and skip even local lookups on blocked input.
    if (
        enable_context_retrieval
        and (ir2.metadata.get("security") or {}).get("is_safe") is not False
    ):
        try:
            from app.agents.context_strategist import ContextStrategist

            # Initialize Strategist (uses WorkerClient internally)
            strategist = ContextStrategist()
            context_results = strategist.retrieve(text, limit=3, expand_query=not offline_only)

            if context_results:
                # Keep relative project paths, never expose host directories to the UI or a model.
                snippets = []
                remaining = 16_000
                for hit in context_results:
                    path = str(hit.get("path") or "unknown").replace("\\", "/")
                    if path.startswith(("/", "~")) or ":" in path or ".." in path.split("/"):
                        path = path.rsplit("/", 1)[-1]
                    excerpt = str(hit.get("snippet") or "")[:remaining]
                    if excerpt:
                        snippets.append(
                            {"path": path, "snippet": excerpt, "score": hit.get("score")}
                        )
                        remaining -= len(excerpt)
                ir2.metadata["context_snippets"] = snippets
                # Notify user via diagnostics
                snippet_files = [r["path"].split("/")[-1] for r in snippets]
                ir2.diagnostics.append(
                    DiagnosticItem(
                        severity="info",
                        message=f"Strategist retrieved {len(snippets)} relevant sources",
                        suggestion=f"Sources: {', '.join(snippet_files)}",
                        category="context",
                    )
                )
        except Exception:
            logger.exception(
                "Context Strategist failed; continuing without retrieved context",
                extra={
                    "enable_context_retrieval": enable_context_retrieval,
                    "text_length": len(text),
                },
            )
    # -------------------------------------------------------------------------

    plugin_ctx = PluginContext(
        text=text,
        language=ir2.language,
        domain=ir2.domain,
        heuristics={
            "intents": ir2.intents,
            "ir_v1_metadata": ir1.metadata,
        },
        ir_metadata=ir2.metadata,
        extra={"ir_v1": ir1},
    )

    plugin_results_v2 = apply_plugins_ir_v2(ir2, plugin_ctx)
    if plugin_results_v2["applied"] or plugin_results_v2["errors"]:
        plugin_meta = _ensure_plugin_metadata(ir2.metadata)
        plugin_meta["applied"].extend(plugin_results_v2["applied"])
        plugin_meta["errors"].extend(plugin_results_v2["errors"])
    return ir2


def compile_text(text: str) -> IR:
    lang = detect_language(text)
    domain, evidence = detect_domain(text)
    coding_ctx = detect_coding_context(text)
    teaching_intent = detect_teaching_intent(text)
    recency_required = detect_recency(text)
    browser_bug_report = detect_browser_bug_report(text)
    live_debug = detect_live_debug(text) if (coding_ctx or browser_bug_report) else False
    goals, tasks = extract_goals_tasks(text, lang)
    length_hint = detect_length_hint(text)
    style, tone = extract_style_tone(text)
    output_format = extract_format(text)
    inputs = extract_inputs(text, lang)
    if inputs.get("format"):
        output_format = inputs["format"]
    steps = build_steps(tasks)

    constraints: List[str] = []
    constraint_origins: dict[str, str] = {}

    def add_constraint(val: str, origin: str):
        v = val.strip()
        if not v:
            return
        constraints.append(v)
        if v not in constraint_origins:
            constraint_origins[v] = origin

    banned: List[str] = []
    tools: List[str] = []
    if recency_required:
        tools.append("web")
        add_constraint(RECENCY_CONSTRAINT_TR if lang == "tr" else RECENCY_CONSTRAINT_EN, "recency")

    is_summary, summary_count = detect_summary(text)
    comparison_items = extract_comparison_items(text)
    variant_count = extract_variant_count(text)
    risk_flags = detect_risk_flags(text)
    ambiguous = task_ambiguities(text)
    clarify_qs = generate_clarify_questions(ambiguous)
    clarify_struct = generate_clarify_questions_struct(ambiguous)
    temporal_flags = extract_temporal_flags(text)
    quantities = extract_quantities(text)
    code_req = detect_code_request(text)

    # Security Scan
    security_result = scan_text(text)
    pii_flags = detect_pii(text)  # Keep existing basic PII detection for now
    if not security_result.is_safe:
        pii_flags.append(f"secrets_detected_{len(security_result.findings)}")

    entities = extract_entities(text)
    complexity = estimate_complexity(text)

    # Domain candidates & confidence ratio
    domain_candidates = detect_domain_candidates(evidence)
    domain_scores: dict[str, int] = {}
    if evidence:
        for ev in evidence:
            d = ev.split(":", 1)[0]
            domain_scores[d] = domain_scores.get(d, 0) + 1
        primary_evidence = domain_scores.get(domain, 0)
        total_evidence = sum(domain_scores.values())
        domain_confidence = (primary_evidence / total_evidence) if total_evidence else None
    else:
        domain_confidence = None

    # Teaching intent enrichment BEFORE IR instantiation
    persona, persona_info = pick_persona(text)
    if live_debug or browser_bug_report:
        persona_info.setdefault("flags", {})["live_debug"] = True
    role = DEFAULT_ROLE_TR if lang == "tr" else DEFAULT_ROLE_EN
    # Developer persona override: if coding context, prefer developer
    if coding_ctx:
        persona = "developer"
        role = DEFAULT_ROLE_DEV_TR if lang == "tr" else DEFAULT_ROLE_DEV_EN
    # If user wants teaching AND not coding, switch to teacher
    if teaching_intent and not coding_ctx:
        persona = "teacher"
        lvl = (inputs.get("level") or "").lower()
        dur = inputs.get("duration")
        if lang == "tr":
            role = "bilgili ve öğretici bir profesör uzman"
            add_constraint("Aşamalı, kavramdan örneğe doğru öğretici anlatım kullan", "teaching")
            add_constraint("Öğrenme konularında analoji kullan", "teaching")
            add_constraint("İlgili güvenilir kaynak önerileri ekle", "teaching")
            if lvl == "beginner":
                add_constraint("Sıfırdan başlayanlar için basit dil kullan", "teaching_level")
            elif lvl == "intermediate":
                add_constraint("Orta seviye için yeterli ayrıntı ekle", "teaching_level")
            elif lvl == "advanced":
                add_constraint("İleri seviye için derin teknik içerik ekle", "teaching_level")
            if dur:
                add_constraint(f"Süre hedefi: {dur} içinde bitecek kapsam", "teaching_duration")
        else:
            role = "a knowledgeable and instructive professor expert"
            add_constraint(
                "Use a progressive, pedagogical flow from concepts to examples", "teaching"
            )
            add_constraint("Use analogies to make concepts clearer", "teaching")
            add_constraint("Include relevant reputable source recommendations", "teaching")
            if lvl == "beginner":
                add_constraint("Use simple language for beginners", "teaching_level")
            elif lvl == "intermediate":
                add_constraint("Provide sufficient detail for intermediate level", "teaching_level")
            elif lvl == "advanced":
                add_constraint(
                    "Include deep technical content for advanced learners", "teaching_level"
                )
            if dur:
                add_constraint(f"Time-bound: target completion within {dur}", "teaching_duration")
        if "structured" not in style:
            style.append("structured")
        if "friendly" not in tone:
            tone.append("friendly")

    # Coding-oriented constraints if code context requested
    if coding_ctx:
        if lang == "tr":
            add_constraint(
                "Önce çalışan, küçük parçalara bölünmüş bir çözüm geliştirin (adım adım).",
                "code_request",
            )
            add_constraint(
                "Kod örneklerini çalıştırılabilir ve kendi kendini açıklayan hale getirin.",
                "code_request",
            )
            add_constraint("Gerektiğinde test veya örnek kullanım ekleyin.", "code_request")
        else:
            add_constraint(
                "Develop a working solution incrementally in small steps.", "code_request"
            )
            add_constraint("Make code examples runnable and self-explanatory.", "code_request")
            add_constraint("Include tests or example usage when appropriate.", "code_request")
        if "concise" not in style:
            style.append("concise")
        # Live debug mode: emphasize reproduction and hypothesis-driven fixes
        if live_debug:
            if lang == "tr":
                add_constraint(
                    "Sorunu yeniden üretmek için minimal bir örnek (MRE) oluştur.", "live_debug"
                )
                add_constraint(
                    "Hata mesajlarını/stack trace’i açıkça alıntıla ve açıklamasını yap.",
                    "live_debug",
                )
                add_constraint(
                    "Hipotez -> Deney -> Sonuç adımlarını kısa döngülerle uygula.", "live_debug"
                )
            else:
                add_constraint("Create a minimal reproducible example (MRE).", "live_debug")
                add_constraint(
                    "Quote and explain error messages/stack traces clearly.", "live_debug"
                )
                add_constraint(
                    "Use Hypothesis -> Experiment -> Result short feedback loops.", "live_debug"
                )
    if is_summary:
        add_constraint("Provide a concise summary", "summary")
        if summary_count:
            add_constraint(f"Max {summary_count} bullet points", "summary_limit")
        output_format = output_format or "markdown"
    if comparison_items and len(comparison_items) >= 2:
        add_constraint("Present a structured comparison", "comparison")
        if output_format == "markdown":
            output_format = "table"
    if variant_count > 1:
        add_constraint(f"Generate {variant_count} distinct variants", "variants")
    professional_advice_domains = {"financial", "health", "legal"}
    if professional_advice_domains.intersection(risk_flags):
        if lang == "tr":
            add_constraint(
                "Riskli alan: profesyonel tavsiye yerine genel bilgi ver (finans/tıp/hukuk)",
                "risk_flags",
            )
        else:
            add_constraint(
                "Risk domain detected: provide general information, not professional advice",
                "risk_flags",
            )
    if pii_flags:
        if lang == "tr":
            add_constraint(
                "Kişisel/özel veri içerebilir: Özel bilgileri maskele ve gizliliğe dikkat et", "pii"
            )
        else:
            add_constraint(
                "Possible personal/sensitive data: anonymize or mask and respect privacy", "pii"
            )
    if code_req:
        if lang == "tr":
            add_constraint("Kod örneklerinde kısa yorum satırları ekle", "code_request")
        else:
            add_constraint("Include brief inline comments in code examples", "code_request")
    if ambiguous:
        if lang == "tr":
            add_constraint(
                "Belirsiz terimleri netleştir: " + ", ".join(sorted(ambiguous)), "ambiguous_terms"
            )
        else:
            add_constraint(
                "Clarify ambiguous terms: " + ", ".join(sorted(ambiguous)), "ambiguous_terms"
            )

    conflicts = detect_conflicts(constraints + [text])

    ir = IR(
        language=lang,
        persona=persona,
        role=role,
        domain=domain,
        goals=goals,
        tasks=tasks,
        inputs=inputs,
        constraints=_canonical_constraints(constraints),
        style=style,
        tone=tone,
        output_format=output_format,
        length_hint=length_hint,
        steps=steps,
        examples=[],
        banned=banned,
        tools=tools,
        metadata={
            "conflicts": conflicts,
            "detected_domain_evidence": evidence,
            "notes": [],
            "summary": str(is_summary).lower(),
            "summary_limit": summary_count if summary_count else None,
            "comparison_items": comparison_items,
            "variant_count": variant_count,
            "original_text": text,
            "persona_evidence": persona_info,
            "risk_flags": risk_flags,
            "entities": entities,
            "complexity": complexity,
            "ambiguous_terms": ambiguous,
            "clarify_questions": clarify_qs,
            "clarify_questions_struct": clarify_struct,
            "code_request": code_req,
            "pii_flags": pii_flags,
            "domain_candidates": domain_candidates,
            "heuristic_version": HEURISTIC_VERSION,
            "domain_scores": domain_scores,
            "domain_confidence": domain_confidence,
            "domain_score_mode": "ratio",
            "temporal_flags": temporal_flags,
            "quantities": quantities,
            "security": {
                "is_safe": security_result.is_safe,
                "findings": security_result.findings,
                "redacted_text": security_result.redacted_text,
            },
        },
    )
    base_constraint_origins = {c: constraint_origins.get(c, "") for c in ir.constraints}
    ir.metadata["constraint_origins"] = dict(base_constraint_origins)

    heuristic_state: Dict[str, Any] = {
        "summary": {"enabled": is_summary, "limit": summary_count},
        "comparison_items": comparison_items,
        "variant_count": variant_count,
        "risk_flags": risk_flags,
        "ambiguous_terms": ambiguous,
        "clarify_questions": clarify_qs,
        "clarify_questions_struct": clarify_struct,
        "temporal_flags": temporal_flags,
        "quantities": quantities,
        "code_request": code_req,
        "pii_flags": pii_flags,
        "entities": entities,
        "complexity": complexity,
        "domain_candidates": domain_candidates,
        "domain_scores": domain_scores,
        "domain_confidence": domain_confidence,
        "persona_evidence": persona_info,
        "detected_domain_evidence": evidence,
        "conflicts": conflicts,
    }

    plugin_ctx = PluginContext(
        text=text,
        language=lang,
        domain=domain,
        heuristics=heuristic_state,
        ir_metadata=ir.metadata,
        extra={
            "inputs": inputs,
            "style": style,
            "tone": tone,
            "tools": tools,
        },
    )

    plugin_results = apply_plugins_ir(ir, plugin_ctx)
    if plugin_results["applied"] or plugin_results["errors"]:
        plugin_meta = _ensure_plugin_metadata(ir.metadata)
        plugin_meta["applied"].extend(plugin_results["applied"])
        plugin_meta["errors"].extend(plugin_results["errors"])

    ir.constraints = _canonical_constraints(ir.constraints)

    final_origins = dict(ir.metadata.get("constraint_origins") or {})
    for constraint, origin in base_constraint_origins.items():
        final_origins.setdefault(constraint, origin)

    normalized_origins: Dict[str, str] = {}
    for constraint in ir.constraints:
        if constraint in final_origins and final_origins[constraint]:
            normalized_origins[constraint] = final_origins[constraint]
        elif constraint in base_constraint_origins:
            normalized_origins[constraint] = base_constraint_origins[constraint]
        else:
            normalized_origins[constraint] = ""

    for entry in plugin_results["applied"]:
        if entry.get("stage") != "ir":
            continue
        for added in entry.get("added_constraints", []):
            target = next(
                (c for c in ir.constraints if c.strip().lower() == added.strip().lower()),
                None,
            )
            if target and not normalized_origins.get(target):
                normalized_origins[target] = f"plugin:{entry['name']}"

    # Drop origins for constraints that were removed downstream
    normalized_origins = {c: normalized_origins.get(c, "") for c in ir.constraints}
    ir.metadata["constraint_origins"] = normalized_origins
    ir.metadata["ir_signature"] = _compute_signature(ir)
    return ir


def generate_trace(ir: IR) -> list[str]:
    """Produce a human-readable trace of heuristic triggers for debugging.

    Only uses existing IR + metadata (no recomputation) so it's deterministic.
    """
    md = ir.metadata or {}
    lines: list[str] = []

    def add(k: str, v):
        lines.append(f"{k}={v}")

    add("heuristic_version", md.get("heuristic_version"))
    add("language", ir.language)
    add("persona", ir.persona)
    # Domain evidence
    ev = md.get("detected_domain_evidence") or []
    add("domain", f"{ir.domain} ({len(ev)} evid)" if ev else ir.domain)
    if ev:
        lines.append("domain_evidence:" + ",".join(ev[:8]))
    add("summary", md.get("summary"))
    limit = md.get("summary_limit")
    if limit:
        add("summary_limit", limit)
    comp_items = md.get("comparison_items") or []
    if comp_items:
        add("comparison_items", len(comp_items))
    add("variant_count", md.get("variant_count"))
    # Domain confidence & scores
    if md.get("domain_confidence") is not None:
        add("domain_conf", f"{md.get('domain_confidence'):.2f}")
    dscores = md.get("domain_scores") or {}
    if dscores:
        packed = ",".join(f"{k}:{v}" for k, v in sorted(dscores.items()))
        add("domain_scores", packed)
    if ir.tools:
        add("tools", ",".join(ir.tools))
    risk = md.get("risk_flags") or []
    if risk:
        add("risk_flags", ",".join(risk))
    amb = md.get("ambiguous_terms") or []
    if amb:
        add("ambiguous_terms", ",".join(sorted(amb)))
    clar = md.get("clarify_questions") or []
    if clar:
        add("clarify_q_count", len(clar))
    if md.get("code_request"):
        add("code_request", True)
    pii = md.get("pii_flags") or []
    if pii:
        add("pii_flags", ",".join(pii))
    candidates = md.get("domain_candidates") or []
    if candidates and len(candidates) > 1:
        add("domain_candidates", ",".join(candidates))
    ents = md.get("entities") or []
    if ents:
        add("entities", ",".join(ents[:6]))
    add("complexity", md.get("complexity"))
    # Persona scores
    pe = md.get("persona_evidence", {})
    scores = pe.get("scores") or {}
    if scores:
        score_line = ",".join(f"{k}:{v}" for k, v in sorted(scores.items()))
        add("persona_scores", score_line)
    add("ir_signature", md.get("ir_signature"))
    return lines


def optimize_ir(ir: IR) -> IR:
    """
    Optimize the IR by:
    - Deduplicating goals and tasks (by first 60 chars)
    - Sorting constraints by priority (descending)
    - Injecting domain-specific baseline constraints if missing
    """

    # 1. Deduplicate goals and tasks
    def dedup(items: List[str]) -> List[str]:
        seen: set = set()
        result = []
        for item in items:
            key = item.strip()[:60].lower()
            if key not in seen:
                seen.add(key)
                result.append(item)
        return result

    ir.goals = dedup(ir.goals)
    ir.tasks = dedup(ir.tasks)

    # 2. Sort constraints by priority (descending) — IR v1 constraints are plain strings,
    #    so we do a best-effort domain-based injection only when the list is short.
    DOMAIN_BASELINE_EN = {
        "coding": "Include type hints, docstrings, and handle edge cases defensively.",
        "software": "Include type hints, docstrings, and handle edge cases defensively.",
        "finance": "Include numerical precision handling and a legal/liability disclaimer.",
        "security": "Apply least-privilege principle, validate all inputs, and log audit events.",
        "ai/nlp": "Cite sources where applicable and flag potential hallucination risks.",
        "education": "Adapt explanations to the learner's level and include practice exercises.",
        "health": "Include a recommendation to consult a qualified professional.",
        "legal": "Include a disclaimer that this is not professional legal advice.",
        "cloud": "Follow infrastructure-as-code best practices and document resource costs.",
        "mlops": "Document model versioning, monitoring strategy, and rollback plan.",
    }
    DOMAIN_BASELINE_TR = {
        "coding": "Tür ipuçları, belge dizeleri ekle ve kenar durumları savunmacı biçimde işle.",
        "software": "Tür ipuçları, belge dizeleri ekle ve kenar durumları savunmacı biçimde işle.",
        "finance": "Sayısal hassasiyet kontrolü ve yasal sorumluluk reddi ekle.",
        "security": "En az ayrıcalık ilkesini uygula, tüm girdileri doğrula, denetim olaylarını kaydet.",
        "ai/nlp": "Uygun olduğunda kaynak belirt ve olası halüsinasyon risklerini işaretle.",
        "education": "Açıklamaları öğrencinin seviyesine uyarla ve pratik alıştırmalar ekle.",
        "health": "Nitelikli bir uzmana danışılmasını tavsiye eden bir uyarı ekle.",
        "legal": "Bunun profesyonel hukuki tavsiye olmadığına dair sorumluluk reddi ekle.",
        "cloud": "Kod olarak altyapı en iyi uygulamalarını takip et ve kaynak maliyetlerini belgele.",
        "mlops": "Model sürümleme, izleme stratejisi ve geri alma planını belgele.",
    }

    domain_key = (ir.domain or "").lower().split("/")[0].strip()
    baselines = DOMAIN_BASELINE_TR if ir.language == "tr" else DOMAIN_BASELINE_EN
    baseline = baselines.get(domain_key) or baselines.get(ir.domain or "")
    if baseline:
        existing_lower = {c.lower()[:40] for c in ir.constraints}
        # Bolt Optimization: Replace any() generator expression with fast-path loop
        baseline_frag = baseline.lower()[:40]
        found = False
        for e in existing_lower:
            if baseline_frag in e:
                found = True
                break
        if not found:
            ir.constraints.append(baseline)

    ir.metadata["optimized"] = True
    return ir
