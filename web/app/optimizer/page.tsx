"use client";

import { useMessages } from "@/lib/i18n/Language";
import { formatUsd } from "@/lib/money";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { AlignLeft, ArrowRight, FileText, GitCompareArrows, ChevronDown, ScanLine } from "lucide-react";
import { apiJson, describeRequestError } from "@/config";
import { showError } from "../lib/showError";
import { toast } from "sonner";
import { Copy, StudioHeader, useServerFeatures } from "../components/Studio";
import { handOff } from "@/lib/lab/records";
import { blank } from "@/lib/lab/experiment";
import { counterFor, optimizeInBrowser, sharedPrefix, type Changes } from "@/lib/optimization";
import DiffViewer from "../components/DiffViewer";
import GuideIntro from "../components/GuideIntro";
import {
    choice,
    ModelOptions,
    PlanUsage,
    ConnectionsLink,
    routerModels,
} from "../components/ConnectedModels";
import { DEFAULT_WEB_MODEL, getBenchmarkModelById } from "../benchmark/modelCatalog";

type OptimizeResponse = {
    text: string;
    before_chars: number;
    after_chars: number;
    before_tokens: number;
    after_tokens: number;
    saved_percent: number;
    changed: boolean;
    provider: string;
    model: string;
    source_language: string;
    tokenizer_method: string;
    estimated_input_cost_usd: number;
    estimated_output_cost_usd: number;
    estimated_savings_usd: number;
    estimated_optimized_input_cost_usd: number;
    english_variant: string;
    english_variant_tokens: number;
    english_variant_cost_usd: number;
    warnings: string[];
    pricing_known: boolean;
    pricing_source: string | null;
    pricing_verified_at: string | null;
    tokenizer_name: string | null;
    token_count_is_estimate: boolean;
    context_length: number | null;
    optimizer_model: string;
    actual_input_tokens: number | null;
    actual_output_tokens: number | null;
    actual_cost_usd: number | null;
    estimated_actual_cost_usd: number | null;
    optimizer_provider: string;
    optimizer_call_usage?: Record<string, unknown> | null;
    english_optimizer_call_usage?: Record<string, unknown> | null;
};

const DEFAULT_OPTIMIZER_PROVIDER = "openrouter";
const DEFAULT_OPTIMIZER_MODEL = DEFAULT_WEB_MODEL;
const DEFAULT_TOKENIZER_METHOD = "Unknown estimation method";

function toFiniteNumber(value: unknown, fallback = 0): number {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function toStringValue(value: unknown, fallback = ""): string {
    return typeof value === "string" ? value : fallback;
}

function toWarnings(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return [];
    }
    return value.filter(
        (warning): warning is string => typeof warning === "string" && warning.trim().length > 0,
    );
}

function normalizeOptimizeResponse(data: Partial<OptimizeResponse>): OptimizeResponse {
    const beforeTokens = toFiniteNumber(data.before_tokens);
    const afterTokens = toFiniteNumber(data.after_tokens);
    const calculatedSavedPercent =
        beforeTokens > 0 ? Number((((beforeTokens - afterTokens) / beforeTokens) * 100).toFixed(1)) : 0;

    const hasLegacyPricingFields =
        data.estimated_input_cost_usd !== undefined || data.estimated_output_cost_usd !== undefined;
    return {
        text: toStringValue(data.text),
        before_chars: toFiniteNumber(data.before_chars),
        after_chars: toFiniteNumber(data.after_chars),
        before_tokens: beforeTokens,
        after_tokens: afterTokens,
        saved_percent: toFiniteNumber(data.saved_percent, calculatedSavedPercent),
        changed: Boolean(data.changed),
        provider: toStringValue(data.provider, DEFAULT_OPTIMIZER_PROVIDER),
        model: toStringValue(data.model, DEFAULT_OPTIMIZER_MODEL),
        source_language: toStringValue(data.source_language, "unknown"),
        tokenizer_method: toStringValue(data.tokenizer_method, DEFAULT_TOKENIZER_METHOD),
        estimated_input_cost_usd: toFiniteNumber(data.estimated_input_cost_usd),
        estimated_output_cost_usd: toFiniteNumber(data.estimated_output_cost_usd),
        estimated_savings_usd: toFiniteNumber(data.estimated_savings_usd),
        estimated_optimized_input_cost_usd: toFiniteNumber(
            data.estimated_optimized_input_cost_usd,
            toFiniteNumber(data.estimated_output_cost_usd),
        ),
        english_variant: toStringValue(data.english_variant),
        english_variant_tokens: toFiniteNumber(data.english_variant_tokens),
        english_variant_cost_usd: toFiniteNumber(data.english_variant_cost_usd),
        warnings: toWarnings(data.warnings),
        pricing_known: typeof data.pricing_known === "boolean" ? data.pricing_known : hasLegacyPricingFields,
        pricing_source: typeof data.pricing_source === "string" ? data.pricing_source : null,
        pricing_verified_at: typeof data.pricing_verified_at === "string" ? data.pricing_verified_at : null,
        tokenizer_name: typeof data.tokenizer_name === "string" ? data.tokenizer_name : null,
        token_count_is_estimate: data.token_count_is_estimate !== false,
        context_length: typeof data.context_length === "number" ? data.context_length : null,
        optimizer_model: toStringValue(
            data.optimizer_model,
            toStringValue(data.model, DEFAULT_OPTIMIZER_MODEL),
        ),
        actual_input_tokens: typeof data.actual_input_tokens === "number" ? data.actual_input_tokens : null,
        actual_output_tokens:
            typeof data.actual_output_tokens === "number" ? data.actual_output_tokens : null,
        actual_cost_usd: typeof data.actual_cost_usd === "number" ? data.actual_cost_usd : null,
        estimated_actual_cost_usd:
            typeof data.estimated_actual_cost_usd === "number" ? data.estimated_actual_cost_usd : null,
        optimizer_provider: toStringValue(
            data.optimizer_provider,
            toStringValue(data.provider, DEFAULT_OPTIMIZER_PROVIDER),
        ),
        optimizer_call_usage: data.optimizer_call_usage ?? null,
        english_optimizer_call_usage: data.english_optimizer_call_usage ?? null,
    };
}

function formatEstimatedCost(value: number, pricingKnown: boolean): string {
    return pricingKnown ? formatUsd(value) : "Unavailable";
}

const LANGUAGE_LABELS: Record<string, string> = { tr: "TR", en: "EN" };

function formatLanguage(language: string): string {
    const key = (language ?? "").toLowerCase();
    return LANGUAGE_LABELS[key] ?? "Not detected";
}

function formatProviderName(provider: string): string {
    const normalized = (provider ?? "").toLowerCase();
    if (normalized === "openrouter") {
        return "OpenRouter";
    }
    if (normalized === "local") {
        return "Local";
    }
    return provider || "Unknown";
}

const SAMPLE =
    "Could you please summarize the weekly project report.\nList the   risks and owners.\nList the   risks and owners.\n\n\nNever remove {{project_id}}. Include at most 5 items.\nKeep the command `npm run test` unchanged.";

function PrefixCheck({ input, model }: { input: string; model: string }) {
    const msg = useMessages();
    const [other, setOther] = useState("");
    const [count, setCount] = useState("");
    useEffect(() => {
        let active = true;
        if (!other || !input) return;
        const timeout = setTimeout(() => {
            void counterFor(getBenchmarkModelById(model)).then((m) => {
                if (!active) return;
                const shared = sharedPrefix(input, other);
                setCount(
                    msg("{count} characters · ~{tokens} shared input tokens · {method}", {
                        count: shared.length,
                        tokens: m.count(shared),
                        method: m.method,
                    }),
                );
            });
        }, 220);
        return () => {
            active = false;
            clearTimeout(timeout);
        };
    }, [input, other, model, msg]);
    return (
        <details className="st-details opt-prefix">
            <summary>
                {msg("Check a reusable prefix")} <ChevronDown />
            </summary>
            <div className="st-stack">
                <label className="st-field">
                    {msg("Another request")}
                    <textarea
                        rows={4}
                        value={other}
                        maxLength={20000}
                        onChange={(e) => {
                            setCount("");
                            setOther(e.target.value);
                        }}
                        placeholder={msg("Paste a second prompt with the same opening instructions…")}
                    />
                </label>
                {other && input && <strong role="status">{count}</strong>}
                <p className="st-muted">
                    {msg(
                        "Compares the identical beginning of two prompts in this browser. Keep stable instructions first and changing inputs last where order permits. Only provider usage can confirm a cache hit.",
                    )}
                </p>
            </div>
        </details>
    );
}

function Impact({
    result: r,
    limit,
    changes,
}: {
    result: OptimizeResponse;
    limit: number;
    changes?: Changes;
}) {
    const msg = useMessages();
    const [uses, setUses] = useState(100);
    const cost = (n: number) => formatEstimatedCost(n, r.pricing_known);
    const saved = r.estimated_input_cost_usd - r.estimated_optimized_input_cost_usd;
    const actual = r.actual_cost_usd ?? r.estimated_actual_cost_usd;
    const scale = Math.max(r.before_tokens, r.after_tokens, 1);
    const secondary = r.english_optimizer_call_usage?.cost;
    const extra = typeof secondary === "number" && Number.isFinite(secondary) ? secondary : null;
    return (
        <>
            <div className="st-flex st-between">
                <h3>
                    {r.saved_percent < 0
                        ? msg("Input token increase")
                        : r.saved_percent > 0
                          ? msg("Input tokens saved")
                          : msg("Input tokens unchanged")}
                </h3>
                <span className="opt-saved">{Math.abs(r.saved_percent)}%</span>
            </div>
            <div className="opt-bars">
                {[
                    {
                        title: "Original estimate",
                        n: r.before_tokens,
                        c: r.estimated_input_cost_usd,
                        s: "input cost",
                    },
                    {
                        title: "Optimized estimate",
                        n: r.after_tokens,
                        c: r.estimated_optimized_input_cost_usd,
                        s: "optimized cost",
                    },
                ].map((row, i) => (
                    <div key={row.title}>
                        <div className="st-flex st-between">
                            <strong>{msg(row.title)}</strong>
                            <span className="st-count">~{row.n}</span>
                        </div>
                        <span className="lab-track">
                            <i className={`agent-${1 - i}`} style={{ width: (row.n / scale) * 100 + "%" }} />
                        </span>
                        <span className="st-muted">
                            {cost(row.c)} {msg(row.s)}
                        </span>
                    </div>
                ))}
            </div>
            <div className="opt-facts">
                <div>
                    <span>{msg("Token target")}</span>
                    <strong>
                        {r.after_tokens <= limit
                            ? msg("{count} left", { count: limit - r.after_tokens })
                            : msg("{count} over", { count: r.after_tokens - limit })}
                    </strong>
                </div>
                <div>
                    <span>{msg("Characters")}</span>
                    <strong>
                        {r.before_chars} → {r.after_chars}
                    </strong>
                </div>
                {r.optimizer_provider !== "local" && (
                    <div>
                        <span>{msg("Input language")}</span>
                        <strong>{formatLanguage(r.source_language)}</strong>
                    </div>
                )}
                <div>
                    <span>{msg("Count method")}</span>
                    <strong>{r.tokenizer_method}</strong>
                </div>
                {r.optimizer_provider !== "local" && (
                    <>
                        <div>
                            <span>{msg("Optimizer")}</span>
                            <strong>
                                {formatProviderName(r.optimizer_provider)} / {r.optimizer_model}
                            </strong>
                        </div>
                        <div>
                            <span>{msg("First call · input / output")}</span>
                            <strong>
                                {r.actual_input_tokens ?? "—"} / {r.actual_output_tokens ?? "—"}
                            </strong>
                        </div>
                        <div>
                            <span>
                                {r.actual_cost_usd == null ? msg("Estimated") : msg("Reported")}{" "}
                                {msg("optimization cost")}
                            </span>
                            <strong>{actual == null ? msg("Unavailable") : formatUsd(actual)}</strong>
                        </div>
                        {r.english_optimizer_call_usage && (
                            <div>
                                <span>{msg("English variant cost")}</span>
                                <strong>{extra == null ? msg("Unavailable") : formatUsd(extra)}</strong>
                            </div>
                        )}
                    </>
                )}
            </div>
            {r.pricing_known && (
                <div className="opt-reuse">
                    <label>
                        {msg("Expected requests")}
                        <input
                            type="number"
                            min={1}
                            max={1000000}
                            value={uses || ""}
                            onChange={(e) =>
                                setUses(Math.max(0, Math.min(1e6, Math.floor(Number(e.target.value)))))
                            }
                            onBlur={() => setUses(uses || 1)}
                        />
                    </label>
                    <div className="st-flex st-between">
                        <span>
                            {msg("Estimated input")} {saved < 0 ? msg("increase") : msg("savings")}
                        </span>
                        <strong>{formatUsd(Math.abs(saved) * uses)}</strong>
                    </div>
                    <p className="st-muted">
                        {msg("Standard input rates for")} {r.model} ·{" "}
                        {r.pricing_verified_at ?? msg("undated")}
                        {msg(". Excludes output, cache discounts and rewriting costs.")}
                    </p>
                    {saved > 0 && actual != null && (!r.english_optimizer_call_usage || extra != null) && (
                        <p className="st-muted">
                            {msg("Estimated break-even after")} {Math.ceil((actual + (extra ?? 0)) / saved)}{" "}
                            {msg("uses.")}
                        </p>
                    )}
                </div>
            )}
            {changes && (
                <p className="st-muted">
                    {msg("Edits ·")} {changes.spaces} {msg("spacing ·")} {changes.greetings} {msg("filler ·")}{" "}
                    {changes.blanks} {msg("blank lines ·")} {changes.duplicates} {msg("repeated lines ·")}{" "}
                    {changes.protected} {msg("lines kept verbatim")}
                </p>
            )}
            {r.warnings.map((w, i) => (
                <p key={i} className="st-muted">
                    {w}
                </p>
            ))}
        </>
    );
}

export default function OptimizerPage() {
    const msg = useMessages();
    const router = useRouter();
    const { enabled: available, models } = useServerFeatures();
    const [input, setInput] = useState("");
    const [selection, setModel] = useState(DEFAULT_WEB_MODEL);
    const [limit, setLimit] = useState(1000);
    const [local, setLocal] = useState(true);
    const model = local ? selection : choice(models, selection).id;
    const [translation, setTranslation] = useState(false);
    const [trim, setTrim] = useState(true);
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<OptimizeResponse | null>(null);
    const [changes, setChanges] = useState<Changes>();
    const [showDiff, setDiff] = useState(false);
    const [error, setError] = useState("");
    const running = useRef(false);
    const current = useRef<HTMLElement>(null);
    useEffect(() => {
        try {
            const saved = localStorage.getItem("promptc_optimizer_prompt");
            if (saved) queueMicrotask(() => setInput((current) => current || saved));
        } catch {
            /* Storage can be disabled. */
        }
    }, []);
    function reset() {
        setResult(null);
        setError("");
        setDiff(false);
        setChanges(undefined);
    }
    function changeInput(value: string) {
        reset();
        setInput(value);
    }
    function selectEngine(offline: boolean) {
        reset();
        setLocal(offline);
        if (offline && !getBenchmarkModelById(selection)) setModel("local:offline");
    }
    const inBudget = limit >= 1 && limit <= 8000 && Number.isInteger(limit);
    const selected = getBenchmarkModelById(model);
    const canRun =
        Boolean(input.trim()) && input.length <= 20000 && !busy && inBudget && (local || available);
    async function optimize(offline = local) {
        if (running.current || !inBudget || !input.trim() || input.length > 20000 || (!offline && !available))
            return;
        running.current = true;
        setBusy(true);
        reset();
        try {
            if (offline) {
                const { stats, changes } = await optimizeInBrowser(input, limit, trim, selected);
                setChanges(changes);
                setResult(normalizeOptimizeResponse(stats));
            } else {
                const data = await apiJson<OptimizeResponse>("/optimize", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        text: input,
                        max_tokens: limit,
                        provider: model.includes("::") ? "connected" : "openrouter",
                        model,
                        optimizer_model: model,
                        include_english: translation,
                    }),
                });
                const next = normalizeOptimizeResponse(data);
                if (!next.text.trim()) throw Error("No usable output received.");
                setResult(next);
            }
        } catch (e) {
            showError(e);
            setError(
                describeRequestError(e, { fallback: "Optimization failed. The source text is unchanged." }),
            );
        } finally {
            running.current = false;
            setBusy(false);
            if (window.innerWidth <= 760)
                requestAnimationFrame(() => current.current?.scrollIntoView({ block: "start" }));
        }
    }
    function transfer(text: string) {
        try {
            localStorage.setItem("promptc_compiler_prompt", text);
            router.push("/");
        } catch {
            toast.error(msg("Unable to transfer this prompt. Copy it instead."));
        }
    }
    function compare() {
        if (!result) return;
        const setup = {
            ...blank(),
            prompt: input,
            compiled: result.text,
            checks: "? The response meets the original requirements.\n? All constraints, units and exclusions are respected.\n? The result is usable without further edits.",
        };
        try {
            router.push(handOff({ to: "lab", input: setup }));
        } catch {
            toast.error(msg("Could not transfer this comparison."));
        }
    }
    const variant = result?.english_variant?.trim();
    const output = result?.text ?? "";
    return (
        <main className="st opt">
            <StudioHeader name="Token Optimizer">
                <button className="st-btn quiet" onClick={() => router.push("/lab")}>
                    <GitCompareArrows />
                    {msg("Agent Lab")}
                    <ArrowRight />
                </button>
            </StudioHeader>
            <div className="st-page">
                <div className="st-intro">
                    <div>
                        <h1>{msg("Token Optimizer")}</h1>
                        <p>
                            {msg("Shorten a prompt, inspect the edits and estimate the cost of reusing it.")}
                        </p>
                    </div>
                </div>
                <div className="lab-grid">
                    <section className="st-card">
                        <div className="st-card-head">
                            <h2>
                                <FileText />
                                {msg("Original prompt")}
                            </h2>
                            <button
                                className="st-btn quiet"
                                disabled={busy}
                                onClick={() => changeInput(msg(SAMPLE))}
                            >
                                {msg("Use example")}
                            </button>
                        </div>
                        <fieldset disabled={busy} className="st-stack">
                            <div className="st-field">
                                <textarea
                                    aria-label={msg("Original Prompt")}
                                    placeholder={msg("Paste a prompt, skill or set of instructions…")}
                                    rows={10}
                                    maxLength={20000}
                                    value={input}
                                    onChange={(e) => changeInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                                            e.preventDefault();
                                            void optimize();
                                        }
                                    }}
                                />
                                <div className="st-flex st-between">
                                    <span className="st-count">{input.length} / 20000</span>
                                    <button
                                        className="st-btn quiet small"
                                        disabled={!input}
                                        onClick={() => changeInput("")}
                                    >
                                        {msg("Clear")}
                                    </button>
                                </div>
                            </div>
                            <div className="st-flex st-between">
                                <strong>{msg("Engine")}</strong>
                                <div className="st-switch">
                                    <button aria-pressed={local} onClick={() => selectEngine(true)}>
                                        {msg("Browser")}
                                    </button>
                                    <button aria-pressed={!local} onClick={() => selectEngine(false)}>
                                        {msg("AI model")}
                                    </button>
                                </div>
                            </div>
                            <div className="gen-pair opt-pair">
                                <label className="st-field">
                                    {local ? msg("Estimate model") : msg("Optimizer model")}
                                    <select
                                        aria-label={msg("Estimate model")}
                                        value={model}
                                        onChange={(e) => {
                                            reset();
                                            setModel(e.target.value);
                                        }}
                                    >
                                        {local && (
                                            <option value="local:offline">
                                                {msg("No pricing · o200k_base")}
                                            </option>
                                        )}
                                        <ModelOptions models={local ? routerModels : models} />
                                    </select>
                                </label>
                                <label className="st-field">
                                    {msg("Token target")}
                                    <input
                                        type="number"
                                        min={1}
                                        max={8000}
                                        aria-label={msg("Max Tokens")}
                                        value={limit || ""}
                                        onChange={(e) => {
                                            reset();
                                            setLimit(Number(e.target.value));
                                        }}
                                    />
                                </label>
                            </div>
                            {!inBudget && <p role="alert">{msg("Use a whole number from 1 to 8,000.")}</p>}
                            {local ? (
                                <>
                                    <label className="st-check">
                                        <input
                                            type="checkbox"
                                            checked={trim}
                                            onChange={(e) => {
                                                reset();
                                                setTrim(e.target.checked);
                                            }}
                                        />
                                        {msg("Remove common filler and repeated prose")}
                                    </label>
                                    <p className="st-muted">
                                        {msg(
                                            "Runs entirely in this browser. The selected model is used for cost estimates only.",
                                        )}
                                    </p>
                                </>
                            ) : (
                                <>
                                    <label className="st-check">
                                        <input
                                            type="checkbox"
                                            checked={translation}
                                            onChange={(e) => {
                                                reset();
                                                setTranslation(e.target.checked);
                                            }}
                                        />
                                        {msg("Also request an English variant for non-English input")}
                                    </label>
                                    <PlanUsage ids={[model]} />
                                    <p className="st-muted">
                                        {available ? (
                                            msg(
                                                translation
                                                    ? "{provider} receives this text · Up to two billable calls."
                                                    : "{provider} receives this text · One billable call.",
                                                { provider: choice(models, model).providerName },
                                            )
                                        ) : (
                                            <>
                                                {msg(
                                                    "Live models are disabled. Select Browser for local optimization.",
                                                )}{" "}
                                                <ConnectionsLink />
                                            </>
                                        )}
                                    </p>
                                </>
                            )}
                            <button
                                className="st-btn primary gen-submit"
                                aria-busy={busy}
                                disabled={!canRun}
                                onClick={() => void optimize()}
                            >
                                {busy ? msg("Optimizing…") : msg("Optimize & estimate cost")} <ArrowRight />
                            </button>
                            <PrefixCheck input={input} model={model} />
                        </fieldset>
                    </section>
                    <section className="st-card gen-output" ref={current}>
                        <div className="st-card-head">
                            <h2>
                                <ScanLine />
                                {msg("Optimization report")}
                            </h2>
                            {result && (
                                <div className="st-switch">
                                    <button aria-pressed={!showDiff} onClick={() => setDiff(false)}>
                                        {msg("Result")}
                                    </button>
                                    <button aria-pressed={showDiff} onClick={() => setDiff(true)}>
                                        {msg("Changes")}
                                    </button>
                                </div>
                            )}
                        </div>
                        {busy ? (
                            <p className="st-stack" role="status">
                                {msg("Comparing token counts…")}
                            </p>
                        ) : error ? (
                            <div className="st-stack">
                                <h3>
                                    {local ? msg("Local optimization failed") : msg("Cloud Optimizer Alert")}
                                </h3>
                                <p role="alert">{msg(error)}</p>
                                {!local && (
                                    <button
                                        className="st-btn"
                                        onClick={() => {
                                            selectEngine(true);
                                            void optimize(true);
                                        }}
                                    >
                                        {msg("Switch to Local Heuristics (Offline)")}
                                    </button>
                                )}
                            </div>
                        ) : result ? (
                            <div className="st-stack opt-report">
                                {showDiff ? (
                                    <DiffViewer oldText={input} newText={output} />
                                ) : (
                                    <textarea
                                        rows={6}
                                        aria-label={msg("Optimized Result")}
                                        readOnly
                                        value={output}
                                    />
                                )}
                                <div className="st-flex st-between">
                                    <Copy text={output} label={msg("Copy result")} />
                                    <button
                                        className="st-btn"
                                        aria-label={msg("Send optimized result to compiler")}
                                        onClick={() => transfer(output)}
                                    >
                                        {msg("Send to Compiler")}
                                        <ArrowRight />
                                    </button>
                                </div>
                                <Impact result={result} limit={limit} changes={changes} />
                                {output !== input && (
                                    <button className="st-btn" onClick={compare}>
                                        <GitCompareArrows />
                                        {msg("Compare original and optimized in Agent Lab")}
                                    </button>
                                )}
                                {variant && result.source_language !== "en" && variant !== output.trim() && (
                                    <>
                                        <h3>{msg("English compact suggestion")}</h3>
                                        <textarea
                                            aria-label={msg("English variant")}
                                            rows={5}
                                            value={variant}
                                            readOnly
                                        />
                                        <div className="st-flex st-between">
                                            <Copy text={variant} label={msg("Copy English variant")} />
                                            <button
                                                className="st-btn"
                                                aria-label={msg("Send English variant to compiler")}
                                                onClick={() => transfer(variant)}
                                            >
                                                {msg("Send English variant")}
                                                <ArrowRight />
                                            </button>
                                        </div>
                                        <p className="st-muted">
                                            {result.english_variant_tokens} {msg("tokens ·")}{" "}
                                            {formatEstimatedCost(
                                                result.english_variant_cost_usd,
                                                result.pricing_known,
                                            )}{" "}
                                            {msg("per request")}
                                        </p>
                                    </>
                                )}
                                {local && (
                                    <p className="st-muted">
                                        {msg("Optimized in this browser. No model request was sent.")}
                                    </p>
                                )}
                            </div>
                        ) : (
                            <div className="st-stack gen-empty">
                                <GuideIntro kind="optimizer" title={msg("Compare the input and result")}>
                                    {msg(
                                        "See which lines changed, how many tokens you saved and when reuse covers the cost of rewriting.",
                                    )}
                                </GuideIntro>
                                <div className="gen-guide">
                                    <h3>{msg("What to check")}</h3>
                                    <dl>
                                        <div>
                                            <dt>{msg("Exact text")}</dt>
                                            <dd>
                                                {msg("Keep commands, variables, numbers and code intact.")}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt>{msg("Constraints")}</dt>
                                            <dd>
                                                {msg(
                                                    "Check exceptions and instructions about what to avoid.",
                                                )}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt>{msg("Quality")}</dt>
                                            <dd>
                                                {msg("Compare both prompts on the same task in Agent Lab.")}
                                            </dd>
                                        </div>
                                    </dl>
                                </div>
                                <div className="opt-rate">
                                    <h3>
                                        <AlignLeft /> {selected?.label ?? msg("Local text count")}
                                    </h3>
                                    <p>
                                        {selected
                                            ? msg("{price} per million input tokens · {date}", {
                                                  price: formatUsd(selected.inputRatePerMillion),
                                                  date: selected.verifiedAt,
                                              })
                                            : msg("Pricing unavailable")}
                                    </p>
                                    <p className="st-muted">
                                        {!selected || selected.tokenizer === "GPT"
                                            ? msg("Uses o200k_base for message text.")
                                            : msg("Uses a byte and word estimate for this tokenizer.")}{" "}
                                        {msg("Provider counts can vary with message formatting and tools.")}
                                    </p>
                                </div>
                            </div>
                        )}
                    </section>
                </div>
            </div>
        </main>
    );
}
