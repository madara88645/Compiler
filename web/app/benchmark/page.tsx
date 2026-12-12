"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChartNoAxesColumn, FileText, FlaskConical, Play, Scale } from "lucide-react";
import { apiJson, TimeoutError, withTimeout } from "@/config";
import { handOff } from "@/lib/lab/records";
import { blank } from "@/lib/lab/experiment";
import { starterChecks } from "@/lib/lab/advisor";
import DiffViewer from "../components/DiffViewer";
import { StudioHeader, Ribbon, useAvailability } from "../components/Studio";
import BenchmarkResults, { type BenchmarkData as BenchmarkPayload } from "../components/BenchmarkResults";
import { showError } from "../lib/showError";
import { BENCHMARK_MODEL_GROUPS, DEFAULT_WEB_MODEL, getBenchmarkModelById } from "./modelCatalog";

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
        !["heuristic", "llm"].includes(String(payload.judge_method)) ||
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
    const change = data.improvement_score;
    const demo = data.model === "mock";
    return (
        <div className="st-stack">
            <section className="st-card">
                <div className="st-card-head">
                    <h2>
                        <ChartNoAxesColumn />
                        Score comparison
                    </h2>
                    <span className={"st-chip" + (demo ? " gold" : "")}>
                        {demo
                            ? "Sample data"
                            : data.judge_method === "llm"
                              ? "AI judge"
                              : "Rule-based fallback"}
                    </span>
                </div>
                <div className="st-stack">
                    {demo && (
                        <p className="st-muted">
                            Sample task · Explain how offline search works. The scores below are illustrative.
                        </p>
                    )}
                    <div className="st-flex st-between">
                        <div className="lab-legend">
                            <span>
                                <i className="agent-1" />
                                Raw
                            </span>
                            <span>
                                <i className="agent-0" />
                                Compiled
                            </span>
                        </div>
                        <span className="st-count">Score out of 10</span>
                    </div>
                    <div>
                        {Object.entries(metricNames).map(([key, title]) => {
                            const pair = data.metrics[key as keyof typeof metricNames];
                            return (
                                <div key={key} className="lab-chart-row">
                                    <div>
                                        <strong>{title}</strong>
                                        <small>{sign(pair.compiled - pair.raw)} points</small>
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
                                                        {index ? "Compiled" : "Raw"}{" "}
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
                                {data.winner === "tie"
                                    ? "TIE"
                                    : data.winner === "raw"
                                      ? "RAW PROMPT"
                                      : "COMPILED PROMPT"}
                            </strong>
                            <strong>{change === null ? "—" : sign(change) + "%"}</strong>
                        </div>
                        <p>
                            {change === null
                                ? "The raw score is zero. Relative change is undefined."
                                : "Percentage change in the mean score from raw to compiled. All three checks have equal weight."}
                        </p>
                        {!demo && (
                            <p>
                                {data.judge_method === "llm"
                                    ? "The judge sees the first 2,000 characters of each reply."
                                    : "The model judge was unavailable. Local rules scored structure, length and safety cues."}{" "}
                                Check factual accuracy separately.
                            </p>
                        )}
                    </div>
                </div>
            </section>
            <section className="st-card">
                <div className="st-card-head">
                    <h2>
                        <FileText />
                        Responses
                    </h2>
                </div>
                <div className="st-stack">
                    <div>
                        <strong>Raw</strong>
                        <pre>{data.raw_output}</pre>
                    </div>
                    <div>
                        <strong>Compiled</strong>
                        <pre>{data.compiled_output}</pre>
                    </div>
                    <details className="st-details">
                        <summary>Compiled prompt</summary>
                        <pre>{data.compiled_prompt}</pre>
                    </details>
                    <details className="st-details">
                        <summary>Highlight changes</summary>
                        <DiffViewer oldText={data.raw_output} newText={data.compiled_output} />
                    </details>
                    <BenchmarkResults data={data} />
                </div>
            </section>
        </div>
    );
}

export default function BenchmarkPage() {
    const enabled = useAvailability();
    const [prompt, setPrompt] = useState("");
    const [selected, setSelected] = useState<string>();
    const [data, setData] = useState<BenchmarkPayload | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const request = useRef<AbortController | null>(null);
    const model = selected ?? (enabled ? DEFAULT_WEB_MODEL : "mock");
    const isDemo = model === "mock";
    const configIssue = isBackendConfigIssue(error);
    const status = loading
        ? "Running..."
        : error
          ? "Benchmark failed"
          : data?.model === "mock"
            ? "Demo result"
            : data
              ? `Benchmark complete (${data.processing_ms}ms)`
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
            if (text) localStorage.setItem(storageKey, text);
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
                    body: JSON.stringify({ text: prompt.trim(), model }),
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
                    <FlaskConical />
                    Agent Lab
                    <ArrowRight />
                </button>
            </StudioHeader>
            <div className="st-page">
                <div className="st-intro">
                    <div>
                        <h1>Prompt benchmark</h1>
                        <p>Compare the original request with a compiled prompt on one model.</p>
                    </div>
                    <Ribbon />
                    <span className="st-chip" role="status">
                        {status}
                    </span>
                </div>
                <div className="st-grid">
                    <section className="st-card">
                        <div className="st-card-head">
                            <h2>
                                <Scale />
                                Comparison setup
                            </h2>
                        </div>
                        <fieldset className="st-stack" disabled={loading}>
                            <label className="st-field">
                                Model
                                <select
                                    aria-label="Model"
                                    value={model}
                                    onChange={(e) => choose(e.target.value)}
                                >
                                    <option value="mock">Mock Engine · fixed demo</option>
                                    {BENCHMARK_MODEL_GROUPS.map((group) => (
                                        <optgroup key={group.label} label={group.label} disabled={!enabled}>
                                            {group.options.map((m) => (
                                                <option value={m.id} key={m.id}>
                                                    {m.label} · {m.badge}
                                                </option>
                                            ))}
                                        </optgroup>
                                    ))}
                                </select>
                            </label>
                            {isDemo ? (
                                <p className="st-muted">
                                    The demo uses a fixed sample task. Your prompt stays in this browser.
                                </p>
                            ) : (
                                <p className="st-muted">{getBenchmarkModelById(model)?.helperText}</p>
                            )}
                            <div className="st-field">
                                <div className="st-flex st-between">
                                    <label htmlFor="benchmark-prompt">Original prompt</label>
                                    {prompt && (
                                        <button
                                            className="st-btn quiet"
                                            aria-label="Clear prompt"
                                            onClick={() => change("")}
                                        >
                                            Clear
                                        </button>
                                    )}
                                </div>
                                <textarea
                                    aria-label="Benchmark prompt input"
                                    id="benchmark-prompt"
                                    value={prompt}
                                    rows={6}
                                    maxLength={4000}
                                    placeholder="Write a request to compare or send to Agent Lab…"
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
                                <p>
                                    Running sends your prompt to OpenRouter for two answers and one model
                                    evaluation. Up to three billable calls. Remove sensitive information
                                    first.
                                </p>
                            )}
                            {!enabled && (
                                <p>
                                    Live models are off on this server. To compare your own outputs, use Agent
                                    Lab.
                                </p>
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
                                {isDemo ? "Run Benchmark demo" : "Run Benchmark"}
                                <kbd>⌘ / Ctrl ↵</kbd>
                            </button>
                            {error && (
                                <div className="st-stack" role="alert">
                                    <strong>
                                        {configIssue ? "Cloud Benchmark Unavailable" : "Benchmark Issue"}
                                    </strong>
                                    <p>
                                        {configIssue
                                            ? "This server could not access the requested model."
                                            : error}
                                    </p>
                                    {configIssue && (
                                        <button className="st-btn" onClick={() => choose("mock")}>
                                            Switch to Mock Engine (Demo Trial)
                                        </button>
                                    )}
                                </div>
                            )}
                            <button className="st-btn quiet link" onClick={toLab}>
                                Compare context and skills in Agent Lab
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
                                    Score comparison
                                </h2>
                            </div>
                            <div className="st-stack">
                                <p>
                                    {loading
                                        ? "Waiting for both answers and their evaluation…"
                                        : "Run the same task twice. Inspect how the compiler changes the answer, compare all three scores and copy the report."}
                                </p>
                                {!loading && (
                                    <button className="st-btn" onClick={() => choose("mock")}>
                                        See a worked example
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
