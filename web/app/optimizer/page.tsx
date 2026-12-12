"use client";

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
import { choice, ModelOptions, PlanUsage, ConnectionsLink, routerModels } from "../components/ConnectedModels";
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
                    `${shared.length} characters · ~${m.count(shared)} shared input tokens · ${m.method}`,
                );
            });
        }, 220);
        return () => {
            active = false;
            clearTimeout(timeout);
        };
    }, [input, other, model]);
    return (
        <details className="st-details opt-prefix">
            <summary>
                Check a reusable prefix <ChevronDown />
            </summary>
            <div className="st-stack">
                <label className="st-field">
                    Another request
                    <textarea
                        rows={4}
                        value={other}
                        maxLength={20000}
                        onChange={(e) => {
                            setCount("");
                            setOther(e.target.value);
                        }}
                        placeholder="Paste a second prompt with the same opening instructions…"
                    />
                </label>
                {other && input && <strong role="status">{count}</strong>}
                <p className="st-muted">
                    Compares the identical beginning of two prompts in this browser. Keep stable instructions
                    first and changing inputs last where order permits. Only provider usage can confirm a
                    cache hit.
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
                        ? "Input token increase"
                        : r.saved_percent > 0
                          ? "Input tokens saved"
                          : "Input tokens unchanged"}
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
                            <strong>{row.title}</strong>
                            <span className="st-count">~{row.n}</span>
                        </div>
                        <span className="lab-track">
                            <i className={`agent-${1 - i}`} style={{ width: (row.n / scale) * 100 + "%" }} />
                        </span>
                        <span className="st-muted">
                            {cost(row.c)} {row.s}
                        </span>
                    </div>
                ))}
            </div>
            <div className="opt-facts">
                <div>
                    <span>Token target</span>
                    <strong>
                        {r.after_tokens <= limit
                            ? `${limit - r.after_tokens} left`
                            : `${r.after_tokens - limit} over`}
                    </strong>
                </div>
                <div>
                    <span>Characters</span>
                    <strong>
                        {r.before_chars} → {r.after_chars}
                    </strong>
                </div>
                {r.optimizer_provider !== "local" && (
                    <div>
                        <span>Input language</span>
                        <strong>{formatLanguage(r.source_language)}</strong>
                    </div>
                )}
                <div>
                    <span>Count method</span>
                    <strong>{r.tokenizer_method}</strong>
                </div>
                {r.optimizer_provider !== "local" && (
                    <>
                        <div>
                            <span>Optimizer</span>
                            <strong>
                                {formatProviderName(r.optimizer_provider)} / {r.optimizer_model}
                            </strong>
                        </div>
                        <div>
                            <span>First call · input / output</span>
                            <strong>
                                {r.actual_input_tokens ?? "—"} / {r.actual_output_tokens ?? "—"}
                            </strong>
                        </div>
                        <div>
                            <span>
                                {r.actual_cost_usd == null ? "Estimated" : "Reported"} optimization cost
                            </span>
                            <strong>{actual == null ? "Unavailable" : formatUsd(actual)}</strong>
                        </div>
                        {r.english_optimizer_call_usage && (
                            <div>
                                <span>English variant cost</span>
                                <strong>{extra == null ? "Unavailable" : formatUsd(extra)}</strong>
                            </div>
                        )}
                    </>
                )}
            </div>
            {r.pricing_known && (
                <div className="opt-reuse">
                    <label>
                        Expected requests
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
                        <span>Estimated input {saved < 0 ? "increase" : "savings"}</span>
                        <strong>{formatUsd(Math.abs(saved) * uses)}</strong>
                    </div>
                    <p className="st-muted">
                        Standard input rates for {r.model} · {r.pricing_verified_at ?? "undated"}. Excludes
                        output, cache discounts and rewriting costs.
                    </p>
                    {saved > 0 && actual != null && (!r.english_optimizer_call_usage || extra != null) && (
                        <p className="st-muted">
                            Estimated break-even after {Math.ceil((actual + (extra ?? 0)) / saved)} uses.
                        </p>
                    )}
                </div>
            )}
            {changes && (
                <p className="st-muted">
                    Edits · {changes.spaces} spacing · {changes.greetings} filler · {changes.blanks} blank
                    lines · {changes.duplicates} repeated lines · {changes.protected} lines kept verbatim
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
            toast.error("Unable to transfer this prompt. Copy it instead.");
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
            toast.error("Could not transfer this comparison.");
        }
    }
    const variant = result?.english_variant?.trim();
    const output = result?.text ?? "";
    return (
        <main className="st opt">
            <StudioHeader name="Token Optimizer">
                <button className="st-btn quiet" onClick={() => router.push("/lab")}>
                    <GitCompareArrows />
                    Agent Lab
                    <ArrowRight />
                </button>
            </StudioHeader>
            <div className="st-page">
                <div className="st-intro">
                    <div>
                        <h1>Token Optimizer</h1>
                        <p>Shorten a prompt, inspect the edits and estimate the cost of reusing it.</p>
                    </div>
                </div>
                <div className="lab-grid">
                    <section className="st-card">
                        <div className="st-card-head">
                            <h2>
                                <FileText />
                                Original prompt
                            </h2>
                            <button
                                className="st-btn quiet"
                                disabled={busy}
                                onClick={() => changeInput(SAMPLE)}
                            >
                                Use example
                            </button>
                        </div>
                        <fieldset disabled={busy} className="st-stack">
                            <div className="st-field">
                                <textarea
                                    aria-label="Original Prompt"
                                    placeholder="Paste a prompt, skill or set of instructions…"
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
                                        Clear
                                    </button>
                                </div>
                            </div>
                            <div className="st-flex st-between">
                                <strong>Engine</strong>
                                <div className="st-switch">
                                    <button aria-pressed={local} onClick={() => selectEngine(true)}>
                                        Browser
                                    </button>
                                    <button aria-pressed={!local} onClick={() => selectEngine(false)}>
                                        AI model
                                    </button>
                                </div>
                            </div>
                            <div className="gen-pair opt-pair">
                                <label className="st-field">
                                    {local ? "Estimate model" : "Optimizer model"}
                                    <select
                                        aria-label="Estimate model"
                                        value={model}
                                        onChange={(e) => {
                                            reset();
                                            setModel(e.target.value);
                                        }}
                                    >
                                        {local && (
                                            <option value="local:offline">No pricing · o200k_base</option>
                                        )}
                                        <ModelOptions models={local ? routerModels : models} />
                                    </select>
                                </label>
                                <label className="st-field">
                                    Token target
                                    <input
                                        type="number"
                                        min={1}
                                        max={8000}
                                        aria-label="Max Tokens"
                                        value={limit || ""}
                                        onChange={(e) => {
                                            reset();
                                            setLimit(Number(e.target.value));
                                        }}
                                    />
                                </label>
                            </div>
                            {!inBudget && <p role="alert">Use a whole number from 1 to 8,000.</p>}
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
                                        Remove common filler and repeated prose
                                    </label>
                                    <p className="st-muted">
                                        Runs entirely in this browser. The selected model is used for cost
                                        estimates only.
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
                                        Also request an English variant for non-English input
                                    </label>
                                    <PlanUsage ids={[model]} />
                                    <p className="st-muted">
                                        {available
                                            ? `${choice(models, model).providerName} receives this text · ${translation ? "Up to two billable calls" : "One billable call"}.`
                                            : <>Live models are disabled. Select Browser for local optimization. <ConnectionsLink /></>}
                                    </p>
                                </>
                            )}
                            <button
                                className="st-btn primary gen-submit"
                                aria-busy={busy}
                                disabled={!canRun}
                                onClick={() => void optimize()}
                            >
                                {busy ? "Optimizing…" : "Optimize & estimate cost"} <ArrowRight />
                            </button>
                            <PrefixCheck input={input} model={model} />
                        </fieldset>
                    </section>
                    <section className="st-card gen-output" ref={current}>
                        <div className="st-card-head">
                            <h2>
                                <ScanLine />
                                Optimization report
                            </h2>
                            {result && (
                                <div className="st-switch">
                                    <button aria-pressed={!showDiff} onClick={() => setDiff(false)}>
                                        Result
                                    </button>
                                    <button aria-pressed={showDiff} onClick={() => setDiff(true)}>
                                        Changes
                                    </button>
                                </div>
                            )}
                        </div>
                        {busy ? (
                            <p className="st-stack" role="status">
                                Comparing token counts…
                            </p>
                        ) : error ? (
                            <div className="st-stack">
                                <h3>{local ? "Local optimization failed" : "Cloud Optimizer Alert"}</h3>
                                <p role="alert">{error}</p>
                                {!local && (
                                    <button
                                        className="st-btn"
                                        onClick={() => {
                                            selectEngine(true);
                                            void optimize(true);
                                        }}
                                    >
                                        Switch to Local Heuristics (Offline)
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
                                        aria-label="Optimized Result"
                                        readOnly
                                        value={output}
                                    />
                                )}
                                <div className="st-flex st-between">
                                    <Copy text={output} label="Copy result" />
                                    <button
                                        className="st-btn"
                                        aria-label="Send optimized result to compiler"
                                        onClick={() => transfer(output)}
                                    >
                                        Send to Compiler
                                        <ArrowRight />
                                    </button>
                                </div>
                                <Impact result={result} limit={limit} changes={changes} />
                                {output !== input && (
                                    <button className="st-btn" onClick={compare}>
                                        <GitCompareArrows />
                                        Compare original and optimized in Agent Lab
                                    </button>
                                )}
                                {variant && result.source_language !== "en" && variant !== output.trim() && (
                                    <>
                                        <h3>English compact suggestion</h3>
                                        <textarea
                                            aria-label="English variant"
                                            rows={5}
                                            value={variant}
                                            readOnly
                                        />
                                        <div className="st-flex st-between">
                                            <Copy text={variant} label="Copy English variant" />
                                            <button
                                                className="st-btn"
                                                aria-label="Send English variant to compiler"
                                                onClick={() => transfer(variant)}
                                            >
                                                Send English variant
                                                <ArrowRight />
                                            </button>
                                        </div>
                                        <p className="st-muted">
                                            {result.english_variant_tokens} tokens ·{" "}
                                            {formatEstimatedCost(
                                                result.english_variant_cost_usd,
                                                result.pricing_known,
                                            )}{" "}
                                            per request
                                        </p>
                                    </>
                                )}
                                {local && (
                                    <p className="st-muted">
                                        Optimized in this browser. No model request was sent.
                                    </p>
                                )}
                            </div>
                        ) : (
                            <div className="st-stack gen-empty">
                                <GuideIntro kind="optimizer" title="Compare the input and result">
                                    See which lines changed, how many tokens you saved and when reuse covers
                                    the cost of rewriting.
                                </GuideIntro>
                                <div className="gen-guide">
                                    <h3>What to check</h3>
                                    <dl>
                                        <div>
                                            <dt>Exact text</dt>
                                            <dd>Keep commands, variables, numbers and code intact.</dd>
                                        </div>
                                        <div>
                                            <dt>Constraints</dt>
                                            <dd>Check exceptions and instructions about what to avoid.</dd>
                                        </div>
                                        <div>
                                            <dt>Quality</dt>
                                            <dd>Compare both prompts on the same task in Agent Lab.</dd>
                                        </div>
                                    </dl>
                                </div>
                                <div className="opt-rate">
                                    <h3>
                                        <AlignLeft /> {selected?.label ?? "Local text count"}
                                    </h3>
                                    <p>
                                        {selected
                                            ? `${formatUsd(selected.inputRatePerMillion)} per million input tokens · ${selected.verifiedAt}`
                                            : "Pricing unavailable"}
                                    </p>
                                    <p className="st-muted">
                                        {!selected || selected.tokenizer === "GPT"
                                            ? "Uses o200k_base for message text."
                                            : "Uses a byte and word estimate for this tokenizer."}{" "}
                                        Provider counts can vary with message formatting and tools.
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
