"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import ContextManager from "./components/ContextManager";
import { ArrowRight, FileText, GitCompareArrows, Layers3, FileSliders } from "lucide-react";
import { toast } from "sonner";
import { CircleDot, GitPullRequest, ListChecks, Terminal } from "lucide-react";
import { Assistant, StudioHeader, useServerFeatures } from "./components/Studio";
import { blank, tokens } from "@/lib/lab/experiment";
import { draftQuestions, starterChecks } from "@/lib/lab/advisor";
import { handOff } from "@/lib/lab/records";
import { LoadText } from "./lab/Setup";
import QualityCoach from "./components/QualityCoach";
import ReadinessBanner, { VERDICT_META } from "./components/ReadinessBanner";
import ResultValueStrip from "./components/ResultValueStrip";
import SecurityAlert from "./components/SecurityAlert";
import IntentPolicyPanel from "./components/IntentPolicyPanel";
import OutputSkeleton from "./components/OutputSkeleton";
import PolicyBadge from "./components/PolicyBadge";
import CopyButton from "./components/CopyButton";
import DownloadButton from "./components/DownloadButton";
import { useCompiler } from "./hooks/useCompiler";
import { combineInput, sensitiveDraft, splitRedacted } from "@/lib/privacy";
import { useContextManager } from "./hooks/useContextManager";

import { describeRequestError } from "../config";
import type { CompileMode, ReadinessVerdict } from "../lib/api/types";
import { getCompileTabContent } from "../lib/compileTabContent";

type OutputTab = "intent" | "system" | "user" | "plan" | "expanded" | "json" | "quality";

const READINESS_LEGEND: { verdict: ReadinessVerdict; label: string }[] = [
    { verdict: "ready", label: "Ready" },
    { verdict: "clarify", label: "Clarify" },
    { verdict: "risky", label: "Risky" },
    { verdict: "noise", label: "Not a task" },
];

function TabButton({
    tabKey,
    label,
    hint,
    isActive,
    primary,
    onSelect,
}: {
    tabKey: OutputTab;
    label: string;
    hint: string;
    isActive: boolean;
    primary: boolean;
    onSelect: (key: OutputTab) => void;
}) {
    const [showTip, setShowTip] = useState(false);
    const tipId = useId();

    return (
        <span className="relative inline-flex">
            <button
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`tabpanel-${tabKey}`}
                aria-describedby={showTip ? tipId : undefined}
                id={`tab-${tabKey}`}
                onClick={() => onSelect(tabKey)}
                onMouseEnter={() => setShowTip(true)}
                onMouseLeave={() => setShowTip(false)}
                onFocus={() => setShowTip(true)}
                onBlur={() => setShowTip(false)}
                className={`relative whitespace-nowrap rounded-t-lg px-3 py-2 text-[13px] font-medium transition-all focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:px-4 ${
                    isActive
                        ? "text-white bg-white/10 border-t border-x border-white/10"
                        : "text-zinc-400 hover:text-zinc-200 hover:bg-white/5"
                }`}
            >
                <span>{label}</span>
                {primary && (
                    <span className="ml-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-1.5 py-0.5 align-middle text-[9px] font-mono uppercase tracking-wider text-emerald-300">
                        Use this
                    </span>
                )}
            </button>
            {showTip && (
                <span
                    id={tipId}
                    role="tooltip"
                    className="pointer-events-none absolute left-1/2 top-full z-50 mt-1 w-64 -translate-x-1/2 rounded-md border border-neutral-700 bg-neutral-900 p-2.5 text-left text-xs font-normal leading-snug text-neutral-300 shadow-xl animate-fade-in"
                >
                    {hint}
                </span>
            )}
        </span>
    );
}

function CompilerErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
    return (
        <div className="flex-1 flex items-center justify-center p-10 text-center" role="alert">
            <div className="max-w-md rounded-lg border border-red-500/20 bg-red-500/10 p-6 shadow-xl shadow-red-950/10">
                <div className="mx-auto mb-4 flex h-10 w-10 items-center justify-center rounded-lg border border-red-400/30 bg-red-400/10 text-lg font-semibold text-red-200">
                    !
                </div>
                <h3 className="text-base font-semibold text-white">Compile failed</h3>
                <p className="mt-2 text-sm leading-relaxed text-red-100/80">{describeRequestError(error)}</p>
                <p className="mt-3 text-xs leading-relaxed text-zinc-400">
                    Your prompt is safe in the editor. Try again — if it keeps failing, your connection or the
                    compiler service may be down.
                </p>
                <button
                    type="button"
                    onClick={onRetry}
                    className="mt-5 rounded-lg border border-red-400/30 bg-red-500/20 px-4 py-2 text-sm font-medium text-red-50 transition-colors hover:bg-red-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                >
                    Retry compile
                </button>
            </div>
        </div>
    );
}

export default function Home() {
    const router = useRouter();
    const [prompt, setPrompt] = useState("");
    const [storageReady, setStorageReady] = useState(false);
    const [contextText, setContextText] = useState("");
    const [skill, setSkill] = useState("");
    const [section, setSection] = useState(0);
    const [submitted, setSubmitted] = useState<{ text: string; attached: boolean }>();
    const { enabled: available, compiler: cloudCompiler } = useServerFeatures();
    const [activeTab, setActiveTab] = useState<OutputTab>("user");
    const [conservativeMode, setConservativeMode] = useState(true);
    const [heuristicsOnly, setHeuristicsOnly] = useState(false);

    // Read browser preferences after hydration. A blank server render must never
    // overwrite the existing draft or change the selected engine.
    useEffect(() => {
        queueMicrotask(() => {
            try {
                const saved = localStorage.getItem("promptc_compiler_prompt") ?? "";
                setPrompt((current) => current || saved);
                setConservativeMode(localStorage.getItem("promptc_conservative_mode") !== "false");
                setHeuristicsOnly(localStorage.getItem("promptc_heuristics_only") === "true");
                setStorageReady(true);
            } catch {
                // Storage is optional when the browser is in a restricted profile.
            }
        });
    }, []);

    const {
        loading,
        result,
        status,
        lastError,
        securityFindings,
        redactedText,
        runCompile,
        retry,
        resolveSecurityDecision,
        cancelSecurityReview,
    } = useCompiler();

    const contextManager = useContextManager();
    const { indexStats, contextAttached, detachContext } = contextManager;

    useEffect(() => {
        if (!storageReady) return;
        try {
            if (securityFindings.length || sensitiveDraft(prompt))
                localStorage.removeItem("promptc_compiler_prompt");
            else localStorage.setItem("promptc_compiler_prompt", prompt);
            localStorage.setItem("promptc_conservative_mode", String(conservativeMode));
            localStorage.setItem("promptc_heuristics_only", String(heuristicsOnly));
        } catch {
            // Keep the active editor usable if storage is full.
        }
    }, [storageReady, prompt, conservativeMode, heuristicsOnly, securityFindings.length]);

    const activeMode: CompileMode = conservativeMode ? "conservative" : "default";
    const useLlm = !heuristicsOnly && cloudCompiler !== false;

    const combined = combineInput(prompt, contextText, skill);
    const sources = result?.ir_v2?.metadata?.context_snippets ?? result?.ir?.metadata?.context_snippets ?? [];
    const fresh = submitted?.text === combined && submitted.attached === contextAttached;
    const openLab = () => {
        if (!prompt.trim()) {
            router.push("/lab");
            return;
        }
        const snippets =
            fresh && contextAttached ? sources.map((s) => s.path + "\n" + s.snippet).join("\n\n") : "";
        const input = {
            ...blank(),
            prompt,
            context: [contextText, snippets].filter(Boolean).join("\n\n"),
            skills: [{ name: "Skill 1", text: skill }],
            checks: starterChecks(prompt),
            compiled:
                result && fresh && !contextText.trim() && !skill.trim() && !contextAttached
                    ? getCompileTabContent(result, "expanded")
                    : "",
        };
        try {
            router.push(handOff({ to: "lab", input }));
        } catch {
            toast.error("Unable to transfer this draft. Check tab storage.");
        }
    };
    const handleGenerate = async () => {
        if (combined.length > 20_000) {
            toast.error("Keep the prompt, context and skill under 20,001 characters.");
            return;
        }
        setSubmitted({ text: combined, attached: contextAttached });
        await runCompile(combined, activeMode, useLlm, contextAttached);
    };

    const handleSecurityDecision = async () => {
        if (!fresh || !redactedText.trim()) {
            cancelSecurityReview();
            toast.error("The input has changed or cannot be redacted. Review it before compiling.");
            return;
        }
        const clean = splitRedacted(redactedText, !!contextText.trim(), !!skill.trim());
        setPrompt(clean.prompt);
        setContextText(clean.context);
        setSkill(clean.skill);
        setSection(0);
        setSubmitted({ text: redactedText, attached: contextAttached });
        await resolveSecurityDecision(activeMode, useLlm, contextAttached);
    };

    const handleBenchmarkThisPrompt = () => {
        if (!result) return;
        window.localStorage.setItem("promptc_benchmark_prompt", prompt);
        router.push("/benchmark");
    };

    const handleBuildAgentPack = () => {
        if (!result) return;
        const compiledPrompt = getCompileTabContent(result, "user");
        if (!compiledPrompt) return;
        window.localStorage.setItem("promptc_agent_pack_goal", compiledPrompt);
        router.push("/agent-packs");
    };

    const handleSendToOptimizer = (text: string) => {
        if (!text) return;
        window.localStorage.setItem("promptc_optimizer_prompt", text);
        router.push("/optimizer");
    };

    const fillExample = (text: string, autoCompile = false) => {
        setSection(0);
        setPrompt(text);
        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("#prompt-input")?.focus());
        if (autoCompile) {
            // The demonstration never sends context or invokes a model.
            setSubmitted({ text, attached: false });
            void runCompile(text, activeMode, false, false);
        }
    };

    return (
        <main className="st pc-compiler">
            <StudioHeader name="Compiler">
                <Assistant
                    enabled={available}
                    context={JSON.stringify({
                        prompt,
                        context: contextText,
                        skill,
                        readiness: result?.readiness,
                    })}
                    actions={
                        !prompt.trim() || loading
                            ? []
                            : [
                                  {
                                      name: "Revise prompt",
                                      question: draftQuestions.prompt,
                                      button: "Replace prompt",
                                      apply: (text) => {
                                          setPrompt(text);
                                          setSection(0);
                                      },
                                  },
                                  {
                                      name: "Draft skill",
                                      question: draftQuestions.skill,
                                      button: skill.trim() ? "Replace skill" : "Add skill",
                                      apply: (text) => {
                                          setSkill(text);
                                          setSection(2);
                                      },
                                  },
                                  ...(contextText.trim()
                                      ? [
                                            {
                                                name: "Shorten context",
                                                question: draftQuestions.context,
                                                button: "Replace context",
                                                apply: (text: string) => {
                                                    setContextText(text);
                                                    setSection(1);
                                                },
                                            },
                                        ]
                                      : []),
                              ]
                    }
                    tips={[
                        prompt.trim()
                            ? "Include a measurable outcome and name any files that must stay unchanged."
                            : "Start with a specific task, then attach only the project facts needed to answer it.",
                        result?.readiness?.questions?.[0] ??
                            "Use Agent Lab to compare the task with and without extra context or a skill.",
                    ]}
                    initial="How can I clarify this prompt and reduce unnecessary context?"
                />
            </StudioHeader>
            {/* Security Alert Modal */}
            {securityFindings.length > 0 && (
                <SecurityAlert
                    findings={securityFindings}
                    redactedText={redactedText}
                    onProceedRedacted={handleSecurityDecision}
                    onCancel={cancelSecurityReview}
                />
            )}
            <div className="st-page">
                <div className="st-intro">
                    <div>
                        <h1>Prompt Compiler</h1>
                        <p>
                            Write the task, attach relevant context and check the result before running an
                            agent.
                        </p>
                    </div>
                    <button className="st-btn" onClick={openLab}>
                        <GitCompareArrows />
                        Compare in Agent Lab
                        <ArrowRight />
                    </button>
                </div>
                <div className="pc-compiler-grid">
                    <section className="st-card pc-input">
                        <div className="st-card-head">
                            <h2>Input</h2>
                            <span className="st-count">~{tokens(combined)} tokens</span>
                        </div>
                        <div className="st-stack">
                            <div className="lab-tabs">
                                {[
                                    { name: "Prompt", Icon: FileText },
                                    { name: "Context", Icon: Layers3 },
                                    { name: "Skill", Icon: FileSliders },
                                ].map(({ name, Icon }, i) => (
                                    <button
                                        key={name}
                                        aria-pressed={section === i}
                                        onClick={() => setSection(i)}
                                    >
                                        <Icon />
                                        {name}
                                        {(i === 1 && contextText.trim()) || (i === 2 && skill.trim()) ? (
                                            <span>1</span>
                                        ) : null}
                                    </button>
                                ))}
                            </div>
                            <div hidden={section === 0}>
                                <label className="st-field">
                                    {section === 1 ? "Project context" : "Skill instructions"}
                                    <textarea
                                        rows={8}
                                        maxLength={20000}
                                        value={section === 1 ? contextText : skill}
                                        placeholder={
                                            section === 1
                                                ? "Add relevant files, project facts or constraints…"
                                                : "Paste a SKILL.md file or describe a procedure…"
                                        }
                                        onChange={(e) =>
                                            section === 1
                                                ? setContextText(e.target.value)
                                                : setSkill(e.target.value)
                                        }
                                    />
                                </label>
                                <LoadText onLoad={section === 1 ? setContextText : setSkill} />
                                <p className="st-muted">
                                    Included when you compile. Sent separately to Agent Lab for comparison.
                                </p>
                            </div>
                            <div hidden={section !== 0} className="relative">
                                <label htmlFor="prompt-input" className="sr-only" id="prompt-input-label">
                                    Describe what you want compiled
                                </label>
                                <p id="prompt-input-help" className="sr-only">
                                    Paste a task, bug report or workflow request.
                                </p>
                                <textarea
                                    id="prompt-input"
                                    aria-labelledby="prompt-input-label"
                                    aria-describedby="prompt-input-help"
                                    rows={8}
                                    maxLength={20000}
                                    placeholder="Describe a task, a bug or a workflow…"
                                    value={prompt}
                                    onChange={(e) => {
                                        setPrompt(e.target.value);
                                    }}
                                    onKeyDown={(e) => {
                                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                                            e.preventDefault();
                                            if (!loading && prompt.trim()) void handleGenerate();
                                        }
                                    }}
                                />
                                {prompt && (
                                    <button
                                        className="st-btn quiet pc-clear"
                                        aria-label="Clear prompt"
                                        onClick={() => {
                                            setPrompt("");
                                        }}
                                    >
                                        Clear
                                    </button>
                                )}
                            </div>
                            <div className="pc-engines">
                                <button
                                    type="button"
                                    onClick={() => setConservativeMode((prev) => !prev)}
                                    role="switch"
                                    aria-checked={conservativeMode}
                                    disabled={heuristicsOnly}
                                    aria-label={
                                        conservativeMode ? "Conservative mode ON" : "Conservative mode OFF"
                                    }
                                    title={
                                        heuristicsOnly
                                            ? "Conservative mode only applies to the LLM-backed engine"
                                            : conservativeMode
                                              ? "Conservative mode ON"
                                              : "Conservative mode OFF"
                                    }
                                >
                                    <span aria-hidden="true" />
                                    <span className="flex flex-col items-start leading-none">
                                        <span>Conservative</span>
                                        <span className="mt-1 text-[10px] font-normal opacity-75">
                                            {conservativeMode
                                                ? "Keep the original intent"
                                                : "Allow more rewriting"}
                                        </span>
                                    </span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setHeuristicsOnly((prev) => !prev)}
                                    role="switch"
                                    aria-checked={heuristicsOnly}
                                    aria-label={
                                        heuristicsOnly
                                            ? "Heuristics-only engine ON"
                                            : "Heuristics-only engine OFF"
                                    }
                                    title={
                                        heuristicsOnly
                                            ? "Heuristics only: deterministic server-side engine, no LLM call"
                                            : cloudCompiler === false
                                              ? "The server is using deterministic rules."
                                              : "LLM-backed engine (OpenRouter)"
                                    }
                                >
                                    <span aria-hidden="true" />
                                    <span className="flex flex-col items-start leading-none">
                                        <span>
                                            {heuristicsOnly
                                                ? "No-LLM"
                                                : cloudCompiler === false
                                                  ? "Rules"
                                                  : "Automatic"}
                                        </span>
                                        <span className="mt-1 text-[10px] font-normal opacity-75">
                                            {heuristicsOnly
                                                ? "Heuristics only (no LLM)"
                                                : cloudCompiler === false
                                                  ? "Server rules · AI off"
                                                  : "LLM-backed engine"}
                                        </span>
                                    </span>
                                </button>
                            </div>
                            <div className="flex flex-col gap-4">
                                {contextAttached && indexStats && indexStats.docs > 0 && (
                                    <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300 animate-fade-in shadow-lg shadow-emerald-950/20">
                                        <div className="flex items-center gap-2">
                                            <span className="relative flex h-2 w-2">
                                                <span hidden></span>
                                                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                                            </span>
                                            <span className="font-semibold tracking-wide uppercase text-[10px]">
                                                RAG Context Active
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="font-mono text-[10px] bg-emerald-500/20 px-2 py-0.5 rounded-md text-emerald-200">
                                                {indexStats.docs} {indexStats.docs === 1 ? "doc" : "docs"}{" "}
                                                attached
                                            </span>
                                            <button
                                                type="button"
                                                onClick={detachContext}
                                                className="rounded-md border border-emerald-500/30 bg-black/20 px-2 py-0.5 text-[10px] font-medium text-emerald-100 transition-colors hover:bg-emerald-500/20"
                                            >
                                                Detach
                                            </button>
                                        </div>
                                    </div>
                                )}
                                <button
                                    type="button"
                                    onClick={() => handleGenerate()}
                                    disabled={loading || !prompt.trim()}
                                    aria-busy={loading}
                                    title={
                                        !prompt.trim() ? "Enter a prompt first to compile" : "Compile Prompt"
                                    }
                                    className="st-btn primary pc-submit"
                                >
                                    {loading ? (
                                        <span aria-live="polite">Compiling…</span>
                                    ) : (
                                        <>
                                            Compile Prompt <ArrowRight />{" "}
                                            <kbd
                                                aria-hidden
                                                className="ml-2 hidden text-[11px] font-sans opacity-80 md:inline-block"
                                            >
                                                Ctrl ↵
                                            </kbd>
                                        </>
                                    )}
                                </button>
                            </div>

                            {!!lastError && !loading && (
                                <button
                                    type="button"
                                    aria-label="Retry compile"
                                    className="st-btn"
                                    onClick={() => void retry()}
                                >
                                    Retry
                                </button>
                            )}
                            <details className="st-details pc-rag">
                                <summary>
                                    <Layers3 />
                                    Context library {contextAttached ? "· attached" : ""}
                                </summary>
                                <ContextManager
                                    context={contextManager}
                                    onInsertContext={(text) => {
                                        setContextText((prev) => [prev, text].filter(Boolean).join("\n\n"));
                                        setSection(1);
                                    }}
                                    suggestions={result?.ir?.metadata?.context_suggestions}
                                />
                            </details>
                        </div>
                    </section>
                    <section className="st-card pc-output">
                        <div className="st-card-head">
                            <h2>Output</h2>
                            <span className="st-count" role="status">
                                {status}
                            </span>
                        </div>
                        {/* ── Compiler Output View ── */}
                        {!!lastError && !loading ? (
                            <CompilerErrorState error={lastError} onRetry={() => void retry()} />
                        ) : loading ? (
                            <OutputSkeleton />
                        ) : result ? (
                            <>
                                {result?.readiness && <ReadinessBanner report={result.readiness} />}
                                <ResultValueStrip result={result} />
                                <div className="flex items-center justify-end px-4 pt-3">
                                    <button
                                        type="button"
                                        onClick={handleBenchmarkThisPrompt}
                                        className="group inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.02] px-3 py-1.5 text-xs font-medium text-zinc-400 transition-colors hover:border-purple-400/30 hover:bg-purple-500/5 hover:text-purple-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/50"
                                        aria-label="Benchmark this prompt — raw vs compiled"
                                    >
                                        Benchmark this prompt — raw vs compiled
                                        <span
                                            aria-hidden="true"
                                            className="transition-transform group-hover:translate-x-0.5"
                                        >
                                            {"->"}
                                        </span>
                                    </button>
                                </div>
                                {/* Tabs + policy verdict */}
                                <div className="animate-fade-in flex items-center gap-3 border-b border-white/5 px-4 pt-4 pb-1">
                                    <div className="relative flex min-w-0 flex-1">
                                        <div
                                            role="tablist"
                                            aria-label="Output views"
                                            className="custom-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto scroll-smooth sm:pr-6 lg:pr-0"
                                        >
                                            {(
                                                [
                                                    {
                                                        key: "user",
                                                        label: "User Prompt",
                                                        hint: "The prompt to copy and send to your model. Most users want this tab.",
                                                        primary: true,
                                                    },
                                                    {
                                                        key: "system",
                                                        label: "System Prompt",
                                                        hint: "Role and behavior rules for the model — paste this into a system message.",
                                                        primary: false,
                                                    },
                                                    {
                                                        key: "plan",
                                                        label: "Execution Plan",
                                                        hint: "Step-by-step plan the compiler suggests for carrying out the request.",
                                                        primary: false,
                                                    },
                                                    {
                                                        key: "expanded",
                                                        label: "Long-form",
                                                        hint: "Verbose, fully expanded version of the prompt with all context inlined.",
                                                        primary: false,
                                                    },
                                                    {
                                                        key: "intent",
                                                        label: "Intent",
                                                        hint: "Detected intent and safety policy for this request.",
                                                        primary: false,
                                                    },
                                                    {
                                                        key: "json",
                                                        label: "JSON",
                                                        hint: "Raw machine-readable compile output — useful for piping into other tools.",
                                                        primary: false,
                                                    },
                                                    {
                                                        key: "quality",
                                                        label: "Quality Scores",
                                                        hint: "Quality, clarity, and safety scores the compiler assigned to the result.",
                                                        primary: false,
                                                    },
                                                ] satisfies ReadonlyArray<{
                                                    key: OutputTab;
                                                    label: string;
                                                    hint: string;
                                                    primary: boolean;
                                                }>
                                            ).map(({ key, label, hint, primary }) => (
                                                <TabButton
                                                    key={key}
                                                    tabKey={key}
                                                    label={label}
                                                    hint={hint}
                                                    isActive={activeTab === key}
                                                    primary={primary}
                                                    onSelect={setActiveTab}
                                                />
                                            ))}
                                        </div>
                                        <div
                                            aria-hidden="true"
                                            className="pointer-events-none absolute inset-y-0 right-0 hidden items-center pr-1 sm:flex lg:hidden"
                                        >
                                            <div className="h-full w-8 bg-gradient-to-l from-black/60 to-transparent" />
                                            <span className="ml-[-14px] rounded-full border border-white/10 bg-black/60 px-1.5 text-[11px] leading-none text-zinc-300 backdrop-blur-sm">
                                                ›
                                            </span>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleBuildAgentPack}
                                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-xs font-semibold text-cyan-100 transition-colors hover:bg-cyan-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/50"
                                        title="Send this compiled prompt to Agent Packs to generate repo-ready files"
                                        aria-label="Build agent pack from this compiled prompt"
                                    >
                                        Build agent pack from this
                                    </button>
                                    <PolicyBadge result={result} />
                                </div>

                                {/* Content — one stable tabpanel per tab, hidden when inactive */}

                                {/* intent panel */}
                                <div
                                    role="tabpanel"
                                    id="tabpanel-intent"
                                    aria-labelledby="tab-intent"
                                    hidden={activeTab !== "intent"}
                                    className="flex-1 min-h-0 p-0 overflow-hidden relative group bg-black/20"
                                >
                                    {activeTab === "intent" && (
                                        <div className="absolute inset-0 bg-transparent z-20 animate-fade-in">
                                            <IntentPolicyPanel result={result} />
                                        </div>
                                    )}
                                </div>

                                {/* text-content panels: system, user, plan, expanded */}
                                {(["system", "user", "plan", "expanded"] as const).map((tab) => (
                                    <div
                                        key={tab}
                                        role="tabpanel"
                                        id={`tabpanel-${tab}`}
                                        aria-labelledby={`tab-${tab}`}
                                        hidden={activeTab !== tab}
                                        className="flex-1 min-h-0 p-0 overflow-hidden relative group bg-black/20"
                                    >
                                        {activeTab === tab && (
                                            <>
                                                {/* CRITIC & STRATEGIST UI OVERLAY (Top Right) */}
                                                <div className="absolute top-4 right-6 z-10 flex gap-2">
                                                    {/* Context sources badge */}
                                                    {sources.length > 0 && (
                                                        <div
                                                            className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-indigo-500/10 border border-indigo-500/20 backdrop-blur-md"
                                                            title={sources.map((s) => s.path).join(", ")}
                                                        >
                                                            <div className="text-[10px]">🔎</div>
                                                            <span className="text-[10px] text-indigo-200 font-medium">
                                                                {sources.length}{" "}
                                                                {sources.length === 1 ? "source" : "sources"}{" "}
                                                                retrieved
                                                            </span>
                                                        </div>
                                                    )}

                                                    {/* Quality check badge */}
                                                    {result.critique && (
                                                        <div
                                                            tabIndex={0}
                                                            className={`flex items-center gap-1.5 px-2 py-1 rounded-md border backdrop-blur-md cursor-help group/critic relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                                                                result.critique.verdict === "REJECT"
                                                                    ? "bg-red-500/10 border-red-500/30"
                                                                    : "bg-green-500/10 border-green-500/30"
                                                            }`}
                                                        >
                                                            <div
                                                                className={`w-1.5 h-1.5 rounded-full ${result.critique.verdict === "REJECT" ? "bg-red-400" : "bg-green-400"}`}
                                                            />
                                                            <span
                                                                className={`text-[10px] font-medium ${result.critique.verdict === "REJECT" ? "text-red-200" : "text-green-200"}`}
                                                            >
                                                                Quality check: {result.critique.score}/100
                                                            </span>

                                                            {/* Hover Popup */}
                                                            <div className="absolute top-8 right-0 w-64 bg-zinc-900 border border-white/10 rounded-xl p-3 shadow-2xl opacity-0 invisible group-hover/critic:opacity-100 group-hover/critic:visible group-focus-visible/critic:opacity-100 group-focus-visible/critic:visible transition-all z-50">
                                                                <div className="flex justify-between items-center mb-2">
                                                                    <span className="text-xs font-bold text-zinc-300">
                                                                        Quality check
                                                                    </span>
                                                                    <span
                                                                        className={`text-[10px] px-1.5 py-0.5 rounded ${result.critique.verdict === "REJECT" ? "bg-red-900 text-red-300" : "bg-green-900 text-green-300"}`}
                                                                    >
                                                                        {result.critique.verdict}
                                                                    </span>
                                                                </div>
                                                                <p className="text-[10px] text-zinc-400 mb-2 leading-relaxed">
                                                                    {result.critique.feedback}
                                                                </p>
                                                                {result.critique.issues.length > 0 && (
                                                                    <div className="space-y-1">
                                                                        {result.critique.issues.map(
                                                                            (issue, i) => (
                                                                                <div
                                                                                    key={i}
                                                                                    className="text-[9px] bg-black/20 p-1.5 rounded border border-white/5 text-zinc-400"
                                                                                >
                                                                                    <span className="text-red-400 font-semibold">
                                                                                        [{issue.type}]
                                                                                    </span>{" "}
                                                                                    {issue.description}
                                                                                </div>
                                                                            ),
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>

                                                <label
                                                    htmlFor="compiled-output"
                                                    className="sr-only"
                                                    id="compiled-output-label"
                                                >
                                                    Compiled prompt output
                                                </label>
                                                <textarea
                                                    id="compiled-output"
                                                    aria-labelledby="compiled-output-label"
                                                    className="animate-fade-in w-full h-full overflow-y-auto bg-transparent p-6 pb-24 font-mono text-sm text-zinc-300 resize-none focus:outline-none leading-relaxed selection:bg-blue-500/30"
                                                    readOnly
                                                    value={getCompileTabContent(result, tab)}
                                                />

                                                <div className="absolute bottom-6 right-6 z-20 flex items-center gap-2">
                                                    <DownloadButton
                                                        content={getCompileTabContent(result, tab)}
                                                        filename={`${tab}-prompt.md`}
                                                        mimeType="text/markdown"
                                                        label="Download as Markdown"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleSendToOptimizer(
                                                                getCompileTabContent(result, tab),
                                                            )
                                                        }
                                                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-3 text-xs font-semibold text-emerald-200 shadow-lg transition-all hover:scale-105 hover:bg-emerald-500/20 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                                                        title="Send this tab's content to the Token Optimizer"
                                                        aria-label="Send to Optimizer"
                                                    >
                                                        Send to Optimizer
                                                    </button>
                                                    <CopyButton text={getCompileTabContent(result, tab)} />
                                                </div>
                                            </>
                                        )}
                                    </div>
                                ))}

                                {/* json panel */}
                                <div
                                    role="tabpanel"
                                    id="tabpanel-json"
                                    aria-labelledby="tab-json"
                                    hidden={activeTab !== "json"}
                                    className="flex-1 min-h-0 p-0 overflow-hidden relative group bg-black/20"
                                >
                                    {activeTab === "json" && (
                                        <>
                                            <div className="absolute inset-0 bg-transparent z-20 overflow-auto p-6 animate-fade-in">
                                                <pre className="bg-black/30 p-4 rounded-xl border border-white/5 text-xs font-mono text-zinc-300 overflow-auto h-full shadow-inner">
                                                    {JSON.stringify(result, null, 2)}
                                                </pre>
                                            </div>
                                            <div className="absolute bottom-6 right-6 flex items-center gap-2">
                                                <DownloadButton
                                                    content={JSON.stringify(result, null, 2)}
                                                    filename="compile-result.json"
                                                    mimeType="application/json"
                                                    label="Download as JSON"
                                                />
                                                <CopyButton text={JSON.stringify(result, null, 2)} />
                                            </div>
                                        </>
                                    )}
                                </div>

                                {/* quality panel */}
                                <div
                                    role="tabpanel"
                                    id="tabpanel-quality"
                                    aria-labelledby="tab-quality"
                                    hidden={activeTab !== "quality"}
                                    className="flex-1 min-h-0 p-0 overflow-hidden relative group bg-black/20"
                                >
                                    {activeTab === "quality" && (
                                        <div className="absolute inset-0 bg-transparent z-20 animate-fade-in">
                                            <QualityCoach prompt={prompt} />
                                        </div>
                                    )}
                                </div>
                            </>
                        ) : (
                            <div className="pc-empty">
                                <div>
                                    <h3>Start with a task</h3>
                                    <p>
                                        Describe the outcome you want, or open an example to see how the
                                        compiler structures a request.
                                    </p>
                                </div>
                                <div className="pc-examples">
                                    {!prompt.trim() &&
                                        !contextText.trim() &&
                                        !skill.trim() &&
                                        !contextAttached && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    fillExample(
                                                        "Write a Python script that analyzes an nginx access.log file, counts requests by IP, and flags IPs with more than 100 requests in a minute.",
                                                        true,
                                                    )
                                                }
                                                aria-label="or try an example"
                                                title="Compile the sample with server rules only"
                                            >
                                                <Terminal aria-hidden />
                                                Run a local example
                                                <ArrowRight size={14} aria-hidden />
                                            </button>
                                        )}
                                    <button
                                        type="button"
                                        onClick={() =>
                                            fillExample(
                                                "bug: export button doesnt work on safari??? users complaining in slack, cant repro locally on chrome tho. might be related to the blob download thing we added last sprint. someone said it also happens on firefox mobile sometimes. need this fixed before the friday release, no repro steps written down anywhere sorry",
                                            )
                                        }
                                    >
                                        <CircleDot aria-hidden />
                                        GitHub issue &rarr; implementation brief
                                        <ArrowRight size={14} aria-hidden />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            fillExample(
                                                "fixes the thing where auth tokens expire too early. changed the refresh logic in useAuth.ts and also touched the login page a bit bc it kept throwing an error. didnt write tests yet, will add if reviewers want. also bumped a couple deps while i was in there, hope thats fine",
                                            )
                                        }
                                    >
                                        <GitPullRequest aria-hidden />
                                        PR description &rarr; review checklist
                                        <ArrowRight size={14} aria-hidden />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            fillExample(
                                                "we need a notifications system. users should get emails and maybe push too. admins need to be able to turn it off per user. should probably use some kind of queue so it doesnt slow down the main app but not sure which one, also needs to somehow work with the mobile app",
                                            )
                                        }
                                    >
                                        <ListChecks aria-hidden />
                                        Spec &rarr; implementation plan
                                        <ArrowRight size={14} aria-hidden />
                                    </button>
                                </div>
                                <div>
                                    <h3 style={{ fontSize: 14, letterSpacing: "-.2px" }}>Readiness checks</h3>
                                    <ul>
                                        {READINESS_LEGEND.map(({ verdict, label }) => (
                                            <li key={verdict}>
                                                <strong>{label}</strong>
                                                <span>{VERDICT_META[verdict].meaning}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            </div>
                        )}
                    </section>
                </div>
            </div>
        </main>
    );
}
