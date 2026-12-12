"use client";

import { useMessages } from "@/lib/i18n/Language";
import { formatUsd } from "@/lib/money";
import PairReview from "./PairReview";
import { sensitiveDraft } from "@/lib/privacy";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChartNoAxesColumn, FileText, GitCompareArrows, Play, Scale } from "lucide-react";
import { apiJson, TimeoutError, withTimeout } from "@/config";
import { handOff } from "@/lib/lab/records";
import { blank } from "@/lib/lab/experiment";
import { starterChecks } from "@/lib/lab/advisor";
import DiffViewer from "../components/DiffViewer";
import { choice, ModelOptions, PlanUsage, ConnectionsLink, useModel } from "../components/ConnectedModels";
import { StudioHeader, useServerFeatures } from "../components/Studio";
import BenchmarkResults, { type BenchmarkData as BenchmarkPayload } from "../components/BenchmarkResults";
import { showError } from "../lib/showError";
import { DEFAULT_AUTHOR_MODEL, DEFAULT_WEB_MODEL, getBenchmarkModelById } from "./modelCatalog";

// Client-side safety net so the UI can never wait forever on a request that
// the network/proxy fails to settle. The backend + proxy already enforce their
// own (shorter) timeouts; this is the last-resort backstop on the browser side.
const DEFAULT_BENCHMARK_TIMEOUT_MS = 60_000;
const MIN_BENCHMARK_TIMEOUT_MS = 1_000;

function resolveBenchmarkTimeoutMs(): number {
    const raw = process.env.NEXT_PUBLIC_BENCHMARK_TIMEOUT_MS;
    if (!raw || !raw.trim()) {
        return DEFAULT_BENCHMARK_TIMEOUT_MS;
    }
    const parsed = Number.parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed) || Number.isNaN(parsed) || parsed < MIN_BENCHMARK_TIMEOUT_MS) {
        return DEFAULT_BENCHMARK_TIMEOUT_MS;
    }
    return parsed;
}

const BENCHMARK_TIMEOUT_MS = resolveBenchmarkTimeoutMs();

const BENCHMARK_TIMEOUT_MESSAGE =
    "Benchmark timed out — the model took too long to respond. Try again or switch to the Mock Engine.";
const BENCHMARK_MALFORMED_MESSAGE =
    "Benchmark returned an unexpected response. Try again or switch to the Mock Engine.";

function isFiniteNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

function isMetricPair(value: unknown): boolean {
    if (!value || typeof value !== "object") {
        return false;
    }
    const pair = value as { raw?: unknown; compiled?: unknown };
    return [pair.raw, pair.compiled].every((v) => isFiniteNumber(v) && v >= 0 && v <= 10);
}

// Validate the response against the existing BenchmarkPayload/UI contract so a
// malformed body becomes a clean error instead of crashing the chart or diff.
function isValidBenchmarkPayload(data: unknown): data is BenchmarkPayload {
    if (!data || typeof data !== "object") {
        return false;
    }
    const payload = data as Record<string, unknown>;
    if (typeof payload.raw_output !== "string" || typeof payload.compiled_output !== "string") {
        return false;
    }
    if (payload.winner !== "compiled" && payload.winner !== "raw" && payload.winner !== "tie") {
        return false;
    }
    if (
        payload.version !== 2 ||
        (payload.judge_method !== "heuristic" && payload.judge_method !== "llm") ||
        (payload.judge_model != null && typeof payload.judge_model !== "string") ||
        (payload.judge_first != null &&
            payload.judge_first !== "raw" &&
            payload.judge_first !== "compiled") ||
        (payload.judge_limit != null && (!isFiniteNumber(payload.judge_limit) || payload.judge_limit <= 0)) ||
        (payload.evaluation_note !== undefined && typeof payload.evaluation_note !== "string") ||
        [payload.judge_excerpts, payload.reference_supplied].some(
            (value) => value !== undefined && typeof value !== "boolean",
        ) ||
        [payload.raw_notes, payload.compiled_notes].some(
            (notes) =>
                notes !== undefined && (!Array.isArray(notes) || notes.some((n) => typeof n !== "string")),
        ) ||
        typeof payload.compiled_prompt !== "string" ||
        !payload.compiled_prompt.trim() ||
        !payload.raw_output.trim() ||
        !payload.compiled_output.trim() ||
        (payload.improvement_score !== null && !isFiniteNumber(payload.improvement_score)) ||
        !isFiniteNumber(payload.processing_ms) ||
        payload.processing_ms < 0
    ) {
        return false;
    }
    if (
        payload.order_check !== undefined &&
        (typeof payload.order_check !== "string" ||
            !["off", "consistent", "disagreement", "incomplete"].includes(payload.order_check))
    )
        return false;
    if (
        payload.order_deltas !== undefined &&
        (!Array.isArray(payload.order_deltas) ||
            payload.order_deltas.some((n) => n !== null && (!isFiniteNumber(n) || Math.abs(n) > 10)))
    )
        return false;
    if (
        payload.usage !== undefined &&
        (!Array.isArray(payload.usage) ||
            payload.usage.length > 4 ||
            payload.usage.some(
                (row) =>
                    !row ||
                    !["raw", "compiled", "judge", "reverse"].includes(row.stage) ||
                    [row.input_tokens, row.output_tokens, row.cost_usd].some(
                        (n) => n !== null && (!isFiniteNumber(n) || n < 0),
                    ),
            ))
    )
        return false;
    const metrics = payload.metrics;
    if (!metrics || typeof metrics !== "object") {
        return false;
    }
    const metricGroups = metrics as Record<string, unknown>;
    return (
        isMetricPair(metricGroups.safety) &&
        isMetricPair(metricGroups.clarity) &&
        isMetricPair(metricGroups.conciseness)
    );
}

function buildBenchmarkErrorMessage(error: unknown): string {
    if (error instanceof TimeoutError || (error instanceof Error && error.name === "AbortError")) {
        return BENCHMARK_TIMEOUT_MESSAGE;
    }

    if (error instanceof Error && error.message.trim()) {
        return error.message;
    }

    return "Benchmark failed. Try another model or re-run with the mock engine.";
}

function isBackendConfigIssue(message: string | null): boolean {
    if (!message) {
        return false;
    }

    const normalized = message.toLowerCase();
    return (
        normalized.includes("disabled") ||
        normalized.includes("api key") ||
        normalized.includes("credentials") ||
        normalized.includes("401") ||
        normalized.includes("403") ||
        normalized.includes("unauthorized") ||
        normalized.includes("forbidden") ||
        normalized.includes("provider") ||
        normalized.includes("temporarily unavailable")
    );
}

const DEMO: BenchmarkPayload = {
    model: "mock",
    raw_output: "Search works offline. The index is local.",
    compiled_prompt: "In one sentence, explain how to open offline search and where its index is stored.",
    compiled_output:
        "Press Ctrl + K to open offline search. Its index stays on this device, so you can search without a connection.",
    metrics: {
        safety: { raw: 8, compiled: 8 },
        clarity: { raw: 6, compiled: 9 },
        conciseness: { raw: 6, compiled: 5 },
    },
    improvement_score: 10,
    processing_ms: 0,
    winner: "compiled",
};
const storageKey = "promptc_benchmark_prompt";
const metricNames = { safety: "Safety", clarity: "Clarity", conciseness: "Conciseness" };
const sign = (value: number) => (value > 0 ? "+" : "") + Number(value.toFixed(1));
function Rubric({ data }: { data: BenchmarkPayload }) {
    const msg = useMessages();
    const change = data.improvement_score;
    const checked = data.order_check && data.order_check !== "off";
    const totalCost = data.usage?.every((row) => row.cost_usd != null)
        ? data.usage.reduce((n, row) => n + (row.cost_usd ?? 0), 0)
        : null;
    const demo = data.model === "mock";
    return (
        <div className="st-stack">
            <section className="st-card">
                <div className="st-card-head">
                    <h2>
                        <ChartNoAxesColumn />
                        {msg("Score comparison")}
                    </h2>
                    <span className={"st-chip" + (demo ? " gold" : "")}>
                        {demo
                            ? msg("Sample data")
                            : data.judge_method === "llm"
                              ? msg("AI judge")
                              : msg("Rule-based fallback")}
                    </span>
                </div>
                <div className="st-stack">
                    {demo && (
                        <p className="st-muted">
                            {msg(
                                "Sample task · Explain how offline search works. The scores below are illustrative.",
                            )}
                        </p>
                    )}
                    <div className="st-flex st-between">
                        <div className="lab-legend">
                            <span>
                                <i className="agent-1" />
                                {msg("Raw")}
                            </span>
                            <span>
                                <i className="agent-0" />
                                {msg("Compiled")}
                            </span>
                        </div>
                        <span className="st-count">{msg("Score out of 10")}</span>
                    </div>
                    <div>
                        {Object.entries(metricNames).map(([key, title]) => {
                            const pair = data.metrics[key as keyof typeof metricNames];
                            return (
                                <div key={key} className="lab-chart-row">
                                    <div>
                                        <strong>{msg(title)}</strong>
                                        <small>
                                            {sign(pair.compiled - pair.raw)} {msg("points")}
                                        </small>
                                    </div>
                                    <div className="lab-bars">
                                        {[pair.raw, pair.compiled].map((value, index) => (
                                            <div className="lab-bar" key={index}>
                                                <span className="lab-track">
                                                    <i
                                                        className={index ? "agent-0" : "agent-1"}
                                                        style={{ width: value * 10 + "%" }}
                                                    />
                                                </span>
                                                <span>
                                                    <span className="sr-only">
                                                        {index ? msg("Compiled") : msg("Raw")}{" "}
                                                    </span>
                                                    {value.toFixed(1)}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                    <div className="st-callout">
                        <div className="st-between st-flex">
                            <strong>
                                {data.order_check === "disagreement"
                                    ? msg("ORDER SENSITIVE")
                                    : data.order_check === "incomplete"
                                      ? msg("REVIEW REQUIRED")
                                      : data.winner === "tie"
                                        ? msg("TIE")
                                        : data.winner === "raw"
                                          ? msg("RAW PROMPT")
                                          : msg("COMPILED PROMPT")}
                            </strong>
                            <strong>{change === null ? "—" : sign(change) + "%"}</strong>
                        </div>
                        <p>
                            {change === null
                                ? msg("The raw score is zero. Relative change is undefined.")
                                : msg(
                                      "Percentage change in the mean score from raw to compiled. All three checks have equal weight.",
                                  )}
                        </p>
                        {!demo && (
                            <p>
                                {checked
                                    ? data.evaluation_note
                                    : data.judge_method === "llm"
                                      ? msg("One model judgment. Verify the outcome independently.")
                                      : msg(
                                            "Rule-based estimate only. Safety starts at a neutral 5. Formatting and repetition checks cannot establish correctness.",
                                        )}
                            </p>
                        )}
                        {!!data.order_deltas?.length && (
                            <p>
                                {msg("Compiled minus original, out of 10 ·")}{" "}
                                {data.order_deltas
                                    .map(
                                        (n, i) =>
                                            `Order ${i + 1} · ${n == null ? "unavailable" : (n > 0 ? "+" : "") + n.toFixed(2)}`,
                                    )
                                    .join(" / ")}
                            </p>
                        )}
                    </div>
                    {!!data.usage?.length && (
                        <details className="st-details">
                            <summary>
                                {msg("Reported usage")} {totalCost != null ? "· " + formatUsd(totalCost) : ""}
                            </summary>
                            <div className="st-overflow">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>{msg("Step")}</th>
                                            <th>{msg("Input")}</th>
                                            <th>{msg("Output")}</th>
                                            <th>{msg("USD")}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.usage.map((row) => (
                                            <tr key={row.stage}>
                                                <td>
                                                    {
                                                        {
                                                            raw: "Original",
                                                            compiled: "Compiled",
                                                            judge: "Judge",
                                                            reverse: "Reversed",
                                                        }[row.stage]
                                                    }
                                                </td>
                                                <td>{row.input_tokens ?? "—"}</td>
                                                <td>{row.output_tokens ?? "—"}</td>
                                                <td>{formatUsd(row.cost_usd, false)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <p className="st-muted">
                                {msg(
                                    "Token counts and costs from the provider. Missing measurements are shown as dashes.",
                                )}
                            </p>
                        </details>
                    )}
                    {!demo && (
                        <details className="st-details">
                            <summary>{msg("Scoring evidence")}</summary>
                            <div className="st-stack">
                                {data.judge_model && (
                                    <p>
                                        {msg("Judge ·")} {data.judge_model}
                                        {data.judge_first &&
                                            " · " +
                                                msg("{version} shown first", {
                                                    version: msg(data.judge_first),
                                                })}
                                    </p>
                                )}
                                {data.judge_excerpts && (
                                    <p>
                                        {msg(
                                            "Long replies were excerpted. The judge saw the beginning and end of each, up to",
                                        )}{" "}
                                        {data.judge_limit} {msg("characters.")}
                                    </p>
                                )}
                                {data.reference_supplied && (
                                    <p>
                                        {data.judge_method === "llm"
                                            ? msg("A grading reference was supplied only to the judge.")
                                            : msg("The fallback could not verify the supplied reference.")}
                                    </p>
                                )}
                                {!checked && data.evaluation_note && <p>{data.evaluation_note}</p>}
                                {data.raw_notes?.map((n, i) => (
                                    <p key={"a" + i}>
                                        {msg("Original ·")} {n}
                                    </p>
                                ))}
                                {data.compiled_notes?.map((n, i) => (
                                    <p key={"b" + i}>
                                        {msg("Compiled ·")} {n}
                                    </p>
                                ))}
                            </div>
                        </details>
                    )}
                </div>
            </section>
            <section className="st-card">
                <div className="st-card-head">
                    <h2>
                        <FileText />
                        {msg("Responses")}
                    </h2>
                </div>
                <div className="st-stack">
                    <div>
                        <strong>{msg("Raw")}</strong>
                        <pre>{data.raw_output}</pre>
                    </div>
                    <div>
                        <strong>{msg("Compiled")}</strong>
                        <pre>{data.compiled_output}</pre>
                    </div>
                    <details className="st-details">
                        <summary>{msg("Compiled prompt")}</summary>
                        <pre>{data.compiled_prompt}</pre>
                    </details>
                    <details className="st-details">
                        <summary>{msg("Highlight changes")}</summary>
                        <DiffViewer oldText={data.raw_output} newText={data.compiled_output} />
                    </details>
                    <BenchmarkResults data={data} />
                </div>
            </section>
        </div>
    );
}

export default function BenchmarkPage() {
    const msg = useMessages();
    const { enabled, models } = useServerFeatures();
    const [selectedView, setView] = useState<"run" | "pair" | null>(null);
    const view = selectedView ?? (enabled ? "run" : "pair");
    const [verifyOrder, setVerifyOrder] = useState(false);
    const [judge, setJudge] = useModel(models, DEFAULT_AUTHOR_MODEL);
    const [reference, setReference] = useState("");
    const [prompt, setPrompt] = useState("");
    const [selected, setSelected] = useState<string>();
    const [data, setData] = useState<BenchmarkPayload | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const request = useRef<AbortController | null>(null);
    const model = selected ?? (enabled ? choice(models, DEFAULT_WEB_MODEL).id : "mock");
    const isDemo = model === "mock";
    const configIssue = isBackendConfigIssue(error);
    const status = loading
        ? "Running..."
        : error
          ? "Benchmark failed"
          : data?.model === "mock"
            ? "Demo result"
            : data
              ? msg("Benchmark complete ({duration}ms)", { duration: String(data.processing_ms) })
              : "Ready";
    useEffect(() => {
        try {
            const saved = localStorage.getItem(storageKey);
            if (saved) queueMicrotask(() => setPrompt((current) => current || saved));
        } catch {
            /* Private browsing still supports a single comparison. */
        }
        return () => request.current?.abort();
    }, []);
    function choose(next: string) {
        setSelected(next);
        setError("");
        setData(null);
    }
    function change(text: string) {
        choose(model);
        setPrompt(text);
        try {
            if (text && !sensitiveDraft(text)) localStorage.setItem(storageKey, text);
            else localStorage.removeItem(storageKey);
        } catch {
            /* The editor also works without persistent storage. */
        }
    }
    function toLab() {
        try {
            const compiled = data && data.model !== "mock" ? (data.compiled_prompt ?? "") : "";
            location.assign(
                prompt.trim()
                    ? handOff({
                          to: "lab",
                          input: { ...blank(), prompt, compiled, checks: starterChecks(prompt) },
                      })
                    : "/lab",
            );
        } catch {
            showError(new Error("Unable to transfer this prompt. Check browser storage."));
        }
    }
    async function run() {
        if (request.current) return;
        if (isDemo) {
            setData(DEMO);
            setError("");
            return;
        }
        if (!prompt.trim() || !enabled || prompt.length > 4000) return;
        const controller = new AbortController();
        request.current = controller;
        setLoading(true);
        setError("");
        setData(null);
        try {
            const result = await withTimeout(
                apiJson<BenchmarkPayload>("/benchmark/lab/compare", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        text: prompt.trim(),
                        model,
                        judge_model: judge,
                        ...(verifyOrder ? { reverse_order_check: true } : {}),
                        ...(reference.trim() ? { reference: reference.trim() } : {}),
                    }),
                    signal: controller.signal,
                }),
                BENCHMARK_TIMEOUT_MS,
                () => controller.abort(),
            );
            if (!isValidBenchmarkPayload(result)) throw new Error(BENCHMARK_MALFORMED_MESSAGE);
            setData({ ...result, model });
        } catch (err) {
            const message = buildBenchmarkErrorMessage(err);
            showError(err);
            setError(message);
        } finally {
            request.current = null;
            setLoading(false);
        }
    }
    return (
        <main className="st">
            <StudioHeader name="Benchmark">
                <button className="st-btn quiet" disabled={loading} onClick={toLab}>
                    <GitCompareArrows />
                    {msg("Agent Lab")}
                    <ArrowRight />
                </button>
            </StudioHeader>
            <div className="st-page">
                <div className="st-intro">
                    <div>
                        <h1>{msg("Prompt benchmark")}</h1>
                        <p>
                            {msg(
                                "Compare two recorded replies or benchmark a raw prompt against its compiled version.",
                            )}
                        </p>
                    </div>
                    <div className="st-switch">
                        <button
                            disabled={loading}
                            onClick={() => setView("pair")}
                            aria-pressed={view === "pair"}
                        >
                            {msg("Recorded replies")}
                        </button>
                        <button
                            disabled={loading}
                            onClick={() => setView("run")}
                            aria-pressed={view !== "pair"}
                        >
                            {enabled ? msg("Model run") : msg("Worked example")}
                        </button>
                    </div>
                </div>
                {view && (
                    <div hidden={view !== "pair"}>
                        <PairReview initialTask={prompt} />
                    </div>
                )}
                <div className="st-grid" style={view === "pair" ? { display: "none" } : undefined}>
                    <section className="st-card">
                        <div className="st-card-head">
                            <h2>
                                <Scale />
                                {msg("Comparison setup")}
                            </h2>
                            <span className="st-muted" role="status">
                                {msg(status)}
                            </span>
                        </div>
                        <fieldset className="st-stack" disabled={loading}>
                            <label className="st-field">
                                {msg("Model")}
                                <select
                                    aria-label={msg("Model")}
                                    value={model}
                                    onChange={(e) => choose(e.target.value)}
                                >
                                    <option value="mock">{msg("Worked example · fixed sample")}</option>
                                    {enabled && <ModelOptions models={models} />}
                                </select>
                            </label>
                            {isDemo ? (
                                <p className="st-muted">
                                    {msg(
                                        "The demo uses a fixed sample task. Your prompt stays in this browser.",
                                    )}
                                </p>
                            ) : (
                                <p className="st-muted">{getBenchmarkModelById(model)?.helperText}</p>
                            )}
                            <div className="st-field">
                                <div className="st-flex st-between">
                                    <label htmlFor="benchmark-prompt">{msg("Original prompt")}</label>
                                    {prompt && (
                                        <button
                                            className="st-btn quiet"
                                            aria-label={msg("Clear prompt")}
                                            onClick={() => change("")}
                                        >
                                            {msg("Clear")}
                                        </button>
                                    )}
                                </div>
                                <textarea
                                    aria-label={msg("Benchmark prompt input")}
                                    id="benchmark-prompt"
                                    value={prompt}
                                    rows={6}
                                    maxLength={4000}
                                    placeholder={msg("Write a request to compare or send to Agent Lab…")}
                                    onChange={(e) => change(e.currentTarget.value)}
                                    onKeyDown={(e) => {
                                        if (
                                            (e.ctrlKey || e.metaKey) &&
                                            e.key === "Enter" &&
                                            !e.repeat &&
                                            !e.nativeEvent.isComposing
                                        ) {
                                            e.preventDefault();
                                            void run();
                                        }
                                    }}
                                />
                                <span className="st-count">
                                    {prompt.length} / 4000 · saved in this browser
                                </span>
                            </div>
                            {!isDemo && (
                                <>
                                    <label className="st-field">
                                        {msg("Judge model")}
                                        <select
                                            value={judge}
                                            onChange={(e) => {
                                                setJudge(e.target.value);
                                                choose(model);
                                            }}
                                        >
                                            <ModelOptions models={models} />
                                        </select>
                                    </label>
                                    {judge === model && (
                                        <p className="st-muted">
                                            {msg(
                                                "The judge is the same model as the respondent. Consider an independent model to reduce self-preference.",
                                            )}
                                        </p>
                                    )}
                                    <details className="st-details">
                                        <summary>{msg("Add a reference for the judge")}</summary>
                                        <label className="st-field">
                                            {msg("Expected answer or acceptance criteria")}
                                            <textarea
                                                maxLength={2000}
                                                value={reference}
                                                rows={4}
                                                onChange={(e) => {
                                                    setReference(e.target.value);
                                                    choose(model);
                                                }}
                                                placeholder={msg(
                                                    "State the facts and constraints a good answer must preserve…",
                                                )}
                                            />
                                        </label>
                                        <p className="st-muted">
                                            {msg(
                                                "Only sent to the judge. Excluded from the generated prompts.",
                                            )}
                                        </p>
                                    </details>
                                    <label className="st-check">
                                        <input
                                            type="checkbox"
                                            checked={verifyOrder}
                                            onChange={(e) => {
                                                setVerifyOrder(e.target.checked);
                                                choose(model);
                                            }}
                                        />
                                        {msg("Check both answer orders")}
                                    </label>
                                    <PlanUsage ids={[model, judge]} />
                                    <p className="st-muted">
                                        {verifyOrder
                                            ? msg(
                                                  "Up to four billable requests. Two answers and two judgments in opposite orders.",
                                              )
                                            : msg(
                                                  "Up to three billable requests. Two answers and one comparison in randomized order.",
                                              )}{" "}
                                        {choice(models, model).providerName} {msg("receives the task.")}{" "}
                                        {choice(models, judge).providerName}{" "}
                                        {msg(
                                            "receives the task, reference and both replies. Remove sensitive information first.",
                                        )}
                                    </p>
                                </>
                            )}
                            {!enabled && (
                                <div className="st-stack">
                                    <p className="st-muted">
                                        {msg(
                                            "Live models are off on this server. You can still evaluate your own replies.",
                                        )}{" "}
                                        <ConnectionsLink />
                                    </p>
                                    <button className="st-btn" onClick={() => setView("pair")}>
                                        {msg("Compare recorded replies")} <ArrowRight />
                                    </button>
                                </div>
                            )}
                            <button
                                className="st-btn primary"
                                onClick={run}
                                aria-busy={loading}
                                disabled={
                                    loading ||
                                    (!isDemo && (!prompt.trim() || prompt.length > 4000 || !enabled))
                                }
                            >
                                <Play />
                                {isDemo ? msg("Run Benchmark demo") : msg("Run Benchmark")}
                                <kbd>⌘ / Ctrl ↵</kbd>
                            </button>
                            {error && (
                                <div className="st-stack" role="alert">
                                    <strong>
                                        {configIssue
                                            ? msg("Cloud Benchmark Unavailable")
                                            : msg("Benchmark Issue")}
                                    </strong>
                                    <p>
                                        {configIssue
                                            ? msg("This server could not access the requested model.")
                                            : error}
                                    </p>
                                    {configIssue && (
                                        <button className="st-btn" onClick={() => choose("mock")}>
                                            {msg("View worked example")}
                                        </button>
                                    )}
                                </div>
                            )}
                            <button className="st-btn quiet link" onClick={toLab}>
                                {msg("Compare context and skills in Agent Lab")}
                                <ArrowRight />
                            </button>
                        </fieldset>
                    </section>
                    {data || isDemo ? (
                        <Rubric data={data ?? DEMO} />
                    ) : (
                        <section className="st-card">
                            <div className="st-card-head">
                                <h2>
                                    <ChartNoAxesColumn />
                                    {msg("Score comparison")}
                                </h2>
                            </div>
                            <div className="st-stack">
                                <p>
                                    {loading
                                        ? msg("Waiting for both answers and their evaluation…")
                                        : msg(
                                              "Run the same task twice. Inspect how the compiler changes the answer, compare all three scores and copy the report.",
                                          )}
                                </p>
                                {!loading && (
                                    <button className="st-btn" onClick={() => choose("mock")}>
                                        {msg("See a worked example")}
                                    </button>
                                )}
                            </div>
                        </section>
                    )}
                </div>
            </div>
        </main>
    );
}
