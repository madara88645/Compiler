"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Check, ChevronRight, Copy as CopyIcon, Sparkles, X } from "lucide-react";
import { copyToClipboard } from "../lib/copyToClipboard";
import { BENCHMARK_MODELS, DEFAULT_WEB_MODEL } from "../benchmark/modelCatalog";
import type { Observation } from "@/lib/lab/experiment";

export function useServerFeatures() {
    const [features, set] = useState<{ enabled: boolean; compiler: boolean | null }>({
        enabled: false,
        compiler: null,
    });
    useEffect(() => {
        const c = new AbortController();
        fetch("/benchmark/lab/status", { signal: c.signal, cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((info) => {
                if (!c.signal.aborted)
                    set({
                        enabled: info?.enabled === true,
                        compiler: typeof info?.compiler === "boolean" ? info.compiler : null,
                    });
            })
            .catch(() => {});
        return () => c.abort();
    }, []);
    return features;
}
export function useAvailability() {
    return useServerFeatures().enabled;
}
export async function askModel(
    purpose: "trial" | "assistant",
    prompt: string,
    model: string,
    signal?: AbortSignal,
): Promise<Observation> {
    if (prompt.length > 20000) throw Error("Shorten the input to 20,000 characters or less.");
    const response = await fetch("/benchmark/lab/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose, prompt, model }),
        signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok)
        throw Error(
            typeof data?.detail === "string"
                ? data.detail
                : "The model request failed. Your existing results are safe.",
        );
    if (data?.model !== model || typeof data?.output !== "string" || !data.output.trim())
        throw Error("Incomplete model reply.");
    return {
        output: data.output,
        source: "model",
        inputTokens: data.inputTokens,
        outputTokens: data.outputTokens,
        cost: data.cost,
        ms: data.ms,
    };
}
export function Copy({
    text,
    label = "Copy",
    successMessage,
}: {
    text: string;
    label?: string;
    successMessage?: string;
}) {
    const [copied, set] = useState(false);
    return (
        <button
            type="button"
            disabled={!text}
            className="st-btn quiet"
            onClick={async () => {
                if (await copyToClipboard(text, { successMessage })) {
                    set(true);
                    setTimeout(() => set(false), 1800);
                }
            }}
        >
            {copied ? <Check /> : <CopyIcon />}
            {copied ? "Copied!" : label}
        </button>
    );
}
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const node = ref.current!;
        node.showModal();
        return () => node.close();
    }, []);
    return (
        <dialog
            className="st-modal st"
            ref={ref}
            aria-label={title}
            onCancel={close}
            onClick={(e) => {
                if (e.currentTarget === e.target) close();
            }}
        >
            <div>
                <header className="st-flex st-between">
                    <h2>{title}</h2>
                    <button aria-label="Close dialog" className="st-btn quiet" onClick={close}>
                        <X />
                    </button>
                </header>
                {children}
            </div>
        </dialog>
    );
}
export type AssistantAction = {
    name: string;
    question: string;
    button: string;
    local?: string;
    apply: (text: string) => boolean | void;
};
type AssistantProps = {
    enabled: boolean;
    context: string;
    tips: string[];
    initial?: string;
    actions?: AssistantAction[];
};
export function Assistant({
    enabled,
    context,
    tips,
    initial = "What should I try next?",
    actions = [],
}: AssistantProps) {
    const [open, setOpen] = useState(false);
    const [question, setQuestion] = useState(initial);
    const [action, setAction] = useState("");
    const [answer, setAnswer] = useState({ text: "", error: "", context: "", usage: "" });
    const [busy, setBusy] = useState(false);
    const ctrl = useRef<AbortController | null>(null);
    useEffect(() => () => ctrl.current?.abort(), []);
    const [model, setModel] = useState(DEFAULT_WEB_MODEL);
    const chosen = actions.find((a) => a.name === action);
    const choices = actions.filter((a) => enabled || a.local);
    const payload = JSON.stringify({ evidence: context, question });
    function choose(next?: AssistantAction) {
        setQuestion(next?.question ?? initial);
        setAction(next?.name ?? "");
        setAnswer({ text: next?.local ?? "", error: "", context, usage: next?.local ? "Local draft" : "" });
    }
    function close() {
        ctrl.current?.abort();
        setBusy(false);
        setOpen(false);
    }
    async function send() {
        if (busy || !enabled || !question.trim()) return;
        setBusy(true);
        const request = new AbortController();
        ctrl.current = request;
        setAnswer({ text: "", error: "", context, usage: "" });
        try {
            const result = await askModel("assistant", payload, model, request.signal);
            const usage = [
                model,
                result.inputTokens != null ? result.inputTokens + " in" : null,
                result.outputTokens != null ? result.outputTokens + " out" : null,
                result.cost != null ? "$" + String(result.cost) : null,
            ]
                .filter(Boolean)
                .join(" · ");
            if (!request.signal.aborted) setAnswer({ text: result.output, error: "", context, usage });
        } catch (e) {
            if (!request.signal.aborted)
                setAnswer({ text: "", error: (e as Error).message, context, usage: "" });
        } finally {
            if (!request.signal.aborted) setBusy(false);
        }
    }
    function apply() {
        if (!chosen || busy || answer.context !== context || !answer.text.trim()) return;
        try {
            if (chosen.apply(answer.text.trim()) !== false) {
                choose();
                close();
            }
        } catch (e) {
            setAnswer((old) => ({ ...old, error: (e as Error).message }));
        }
    }
    return (
        <>
            <button className="st-btn advisor" onClick={() => setOpen(true)}>
                <Sparkles />
                Assistant
            </button>
            {open && (
                <Modal title="Compiler assistant" close={close}>
                    <div className="st-stack">
                        <div className="st-callout">
                            <strong>Local suggestions</strong>
                            {tips.map((tip, i) => (
                                <p key={i}>{tip}</p>
                            ))}
                        </div>
                        {!!choices.length && (
                            <div className="st-flex st-actions">
                                {enabled && (
                                    <button
                                        className="st-btn small"
                                        disabled={busy}
                                        aria-pressed={!chosen}
                                        onClick={() => choose()}
                                    >
                                        Ask a question
                                    </button>
                                )}
                                {choices.map((a) => (
                                    <button
                                        className="st-btn small"
                                        key={a.name}
                                        disabled={busy}
                                        aria-pressed={chosen === a}
                                        onClick={() => choose(a)}
                                    >
                                        {a.name}
                                    </button>
                                ))}
                            </div>
                        )}
                        {enabled ? (
                            <>
                                <label className="st-field">
                                    Ask about this work
                                    <textarea
                                        value={question}
                                        maxLength={1000}
                                        rows={3}
                                        onChange={(e) => setQuestion(e.target.value)}
                                        disabled={busy}
                                    />
                                </label>
                                <details className="st-details">
                                    <summary>Review what will be sent to OpenRouter</summary>
                                    <pre>{context}</pre>
                                </details>
                                <div className="st-flex st-between">
                                    <select
                                        aria-label="Assistant model"
                                        disabled={busy}
                                        value={model}
                                        onChange={(e) => setModel(e.target.value)}
                                    >
                                        {BENCHMARK_MODELS.map((m) => (
                                            <option key={m.id} value={m.id}>
                                                {m.label}
                                            </option>
                                        ))}
                                    </select>
                                    <button
                                        className="st-btn primary"
                                        onClick={send}
                                        disabled={busy || !question.trim() || payload.length > 20000}
                                    >
                                        {busy ? "Thinking…" : "Ask AI"}
                                        <ArrowUpRight />
                                    </button>
                                </div>
                                <p className="st-muted">
                                    {payload.length > 20000
                                        ? "Shorten the task or context before sending. "
                                        : ""}
                                    One billable model request. Review the evidence and remove private
                                    information first.
                                </p>
                            </>
                        ) : (
                            <p className="st-muted">
                                Live AI is off on this server. Local suggestions use your current inputs and
                                results. Nothing is sent to a model.
                            </p>
                        )}
                        {answer.context === context && answer.error && <p role="alert">{answer.error}</p>}
                        {answer.context === context && answer.text && (
                            <div className="st-callout st-stack" aria-live="polite">
                                <span className="st-muted">{answer.usage}</span>
                                {chosen ? (
                                    <label className="st-field">
                                        Review draft before applying
                                        <textarea
                                            rows={6}
                                            maxLength={20000}
                                            value={answer.text}
                                            onChange={(e) =>
                                                setAnswer({ ...answer, text: e.target.value, error: "" })
                                            }
                                        />
                                    </label>
                                ) : (
                                    <pre>{answer.text}</pre>
                                )}
                                <div className="st-flex st-between">
                                    <Copy text={answer.text} />
                                    {chosen && (
                                        <button
                                            className="st-btn primary"
                                            disabled={busy || !answer.text.trim()}
                                            onClick={apply}
                                        >
                                            {chosen.button}
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </Modal>
            )}
        </>
    );
}
export function StudioHeader({ name, children }: { name: string; children: ReactNode }) {
    return (
        <header className="st-header">
            <div className="st-crumb">
                Workspace <ChevronRight size={14} />
                <span>{name}</span>
            </div>
            <div className="st-flex">{children}</div>
        </header>
    );
}

export function Ribbon() {
    return (
        <svg aria-hidden="true" className="st-ribbon" viewBox="0 0 315 100" fill="none">
            <defs>
                <linearGradient id="st-wave">
                    <stop stopColor="#71e3b4" stopOpacity="0" />
                    <stop offset=".36" stopColor="#73ebba" />
                    <stop offset=".68" stopColor="#8ebcfa" />
                    <stop offset="1" stopColor="#ae96fa" stopOpacity=".02" />
                </linearGradient>
            </defs>
            {Array.from({ length: 24 }, (_, i) => (
                <path
                    key={i}
                    d={`M0 ${79 - i * 1.7} C98 ${88 - i * 4},93 ${-24 + i * 5},161 ${28 + i * 2} S267 ${103 - i * 5},315 ${59 - i * 0.85}`}
                    stroke="url(#st-wave)"
                    opacity=".65"
                    strokeWidth=".9"
                />
            ))}
        </svg>
    );
}
