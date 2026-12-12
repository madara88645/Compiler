"use client";

import { useMessages } from "@/lib/i18n/Language";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ContextManager from "./components/ContextManager";
import {
    ArrowRight,
    FileText,
    GitCompareArrows,
    Layers3,
    FileSliders,
    PencilLine,
    TextAlignStart,
    CircleDot,
    GitPullRequest,
    ListChecks,
    Terminal,
} from "lucide-react";
import { toast } from "sonner";
import { ModelOptions, PlanUsage } from "./components/ConnectedModels";
import { Assistant, StudioHeader, useServerFeatures } from "./components/Studio";
import GuideIntro from "./components/GuideIntro";
import { blank, tokens } from "@/lib/lab/experiment";
import { draftQuestions, starterChecks } from "@/lib/lab/advisor";
import { handOff } from "@/lib/lab/records";
import { LoadText } from "./lab/Setup";
import CompilerOutput from "./components/CompilerOutput";
import { VERDICT_META } from "./components/ReadinessBanner";
import SecurityAlert from "./components/SecurityAlert";
import OutputSkeleton from "./components/OutputSkeleton";
import { useCompiler } from "./hooks/useCompiler";
import { combineInput, sensitiveDraft, splitRedacted } from "@/lib/privacy";
import { useContextManager } from "./hooks/useContextManager";

import { describeRequestError } from "../config";
import type { CompileMode, ReadinessVerdict } from "../lib/api/types";
import { getCompileTabContent } from "../lib/compileTabContent";

const READINESS_LEGEND: { verdict: ReadinessVerdict; label: string }[] = [
    { verdict: "ready", label: "Ready" },
    { verdict: "clarify", label: "Clarify" },
    { verdict: "risky", label: "Risky" },
    { verdict: "noise", label: "Not a task" },
];

function InputGuide({ section, hasPrompt }: { section: number; hasPrompt: boolean }) {
    const msg = useMessages();
    const [title, help] = [
        hasPrompt
            ? [
                  "Check your request",
                  "Compile to review the prompt, or compare the effect of context and skills in Agent Lab.",
              ]
            : [
                  "Start with a task",
                  "Describe the result you want. Add context for facts and a skill for steps the agent should follow.",
              ],
        [
            "Add the facts",
            "Include details the agent can’t infer, like a deadline or the file it should leave alone.",
        ],
        [
            "Define a repeatable step",
            "Give the agent a method it can reuse. For example, flag missing dates instead of guessing.",
        ],
    ][section];
    return (
        <GuideIntro kind="compiler" active={section} title={msg(title)}>
            {msg(help)}
        </GuideIntro>
    );
}

function CompilerErrorState({
    error,
    onRetry,
    usedModel,
}: {
    error: unknown;
    onRetry?: () => void;
    usedModel: boolean;
}) {
    const msg = useMessages();
    return (
        <div className="flex-1 flex items-center justify-center p-10 text-center" role="alert">
            <div className="max-w-md rounded-lg border border-red-500/20 bg-red-500/10 p-6 shadow-xl shadow-red-950/10">
                <div className="mx-auto mb-4 flex h-10 w-10 items-center justify-center rounded-lg border border-red-400/30 bg-red-400/10 text-lg font-semibold text-red-200">
                    !
                </div>
                <h3 className="text-base font-semibold text-white">{msg("Compile failed")}</h3>
                <p className="mt-2 text-sm leading-relaxed text-red-100/80">{describeRequestError(error)}</p>
                <p className="mt-3 text-xs leading-relaxed text-zinc-400">
                    {onRetry
                        ? msg("Your draft is still in the editor.")
                        : msg(
                              "Input or settings changed. Review them and choose Compile Prompt to send a new request.",
                          )}
                    {usedModel && " " + msg("The previous request may already have used credits.")}
                </p>
                {onRetry && (
                    <button
                        type="button"
                        onClick={onRetry}
                        className="mt-5 rounded-lg border border-red-400/30 bg-red-500/20 px-4 py-2 text-sm font-medium text-red-50 transition-colors hover:bg-red-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                    >
                        {msg("Retry compile")}
                    </button>
                )}
            </div>
        </div>
    );
}

export default function Home() {
    const msg = useMessages();
    const router = useRouter();
    const [prompt, setPrompt] = useState("");
    const [storageReady, setStorageReady] = useState(false);
    const [contextText, setContextText] = useState("");
    const [skill, setSkill] = useState("");
    const [section, setSection] = useState(0);
    const [submitted, setSubmitted] = useState<{
        text: string;
        attached: boolean;
        mode: CompileMode;
        engine: string | null;
    }>();
    const { enabled: available, compiler: serverCompiler, models } = useServerFeatures();
    const [selectedModel, chooseModel] = useState("");
    const model = selectedModel || undefined;
    const cloudCompiler = model ? true : serverCompiler;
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
    } = useCompiler(model);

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
    const useLlm = !heuristicsOnly && cloudCompiler === true;

    // A retry replays the original request. Do not offer it for a different engine or draft.
    const engine = useLlm ? (model ?? "openrouter-default") : null;
    const combined = combineInput(prompt, contextText, skill);
    const sources = result?.ir_v2?.metadata?.context_snippets ?? result?.ir?.metadata?.context_snippets ?? [];
    const fresh = submitted?.text === combined && submitted.attached === contextAttached;
    const sameRequest = fresh && submitted.mode === activeMode && submitted.engine === engine;
    const retryCurrent = sameRequest ? () => void retry() : undefined;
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
            skills: [{ name: msg("Skill 1"), text: skill }],
            checks: starterChecks(prompt),
            compiled:
                result && fresh && !contextText.trim() && !skill.trim() && !contextAttached
                    ? getCompileTabContent(result, "expanded")
                    : "",
        };
        try {
            router.push(handOff({ to: "lab", input }));
        } catch {
            toast.error(msg("Unable to transfer this draft. Check tab storage."));
        }
    };
    const handleGenerate = async () => {
        if (combined.length > 20_000) {
            toast.error(msg("Keep the prompt, context and skill under 20,001 characters."));
            return;
        }
        setSubmitted({ text: combined, attached: contextAttached, mode: activeMode, engine });
        await runCompile(combined, activeMode, useLlm, contextAttached);
    };

    const handleSecurityDecision = async () => {
        if (!sameRequest || !redactedText.trim()) {
            cancelSecurityReview();
            toast.error(msg("Review the input and settings before compiling the redacted text."));
            return;
        }
        const clean = splitRedacted(redactedText, !!contextText.trim(), !!skill.trim());
        setPrompt(clean.prompt);
        setContextText(clean.context);
        setSkill(clean.skill);
        setSection(0);
        setSubmitted({ text: redactedText, attached: contextAttached, mode: activeMode, engine });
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

    const fillExample = (sample: string, autoCompile = false) => {
        const text = msg(sample);
        setSection(0);
        setPrompt(text);
        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("#prompt-input")?.focus());
        if (autoCompile) {
            // The demonstration never sends context or invokes a model.
            setSubmitted({ text, attached: false, mode: activeMode, engine: null });
            void runCompile(text, activeMode, false, false);
        }
    };

    const outputStatus =
        result && submitted && !fresh
            ? msg("Input changed · previous output")
            : result && status.startsWith("Done in ")
              ? msg("Done in {time}ms", { time: result.processing_ms })
              : msg(status);

    return (
        <main className="st pc-compiler">
            <StudioHeader name="Compiler">
                <Assistant
                    models={models}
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
                    initial={msg("How can I clarify this prompt and reduce unnecessary context?")}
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
                            {msg(
                                "Write the task, attach relevant context and check the result before running an agent.",
                            )}
                        </p>
                    </div>
                    <button className="st-btn" onClick={openLab}>
                        <GitCompareArrows />
                        {msg("Compare in Agent Lab")}
                        <ArrowRight />
                    </button>
                </div>
                <div className="pc-compiler-grid">
                    <section className="st-card pc-input">
                        <div className="st-card-head">
                            <h2>
                                <PencilLine />
                                {msg("Input")}
                            </h2>
                            <span className="st-count">
                                ~{tokens(combined)} {msg("tokens")}
                            </span>
                        </div>
                        <div className="st-stack">
                            <div className="lab-tabs input-tabs">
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
                                        {msg(name)}
                                        {(i === 1 && contextText.trim()) || (i === 2 && skill.trim()) ? (
                                            <span>1</span>
                                        ) : null}
                                    </button>
                                ))}
                            </div>
                            <div className="pc-entry" hidden={section === 0}>
                                <label className="st-field">
                                    {section === 1 ? msg("Project context") : msg("Skill instructions")}
                                    <textarea
                                        rows={8}
                                        maxLength={20000}
                                        value={section === 1 ? contextText : skill}
                                        placeholder={
                                            section === 1
                                                ? msg("Add relevant files, project facts or constraints…")
                                                : msg("Paste a SKILL.md file or describe a procedure…")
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
                                    {msg(
                                        "Included when you compile. Sent separately to Agent Lab for comparison.",
                                    )}
                                </p>
                            </div>
                            <div hidden={section !== 0} className="pc-entry relative">
                                <label htmlFor="prompt-input" className="sr-only" id="prompt-input-label">
                                    {msg("Describe what you want compiled")}
                                </label>
                                <p id="prompt-input-help" className="sr-only">
                                    {msg("Paste a task, bug report or workflow request.")}
                                </p>
                                <textarea
                                    id="prompt-input"
                                    aria-labelledby="prompt-input-label"
                                    aria-describedby="prompt-input-help"
                                    rows={8}
                                    maxLength={20000}
                                    placeholder={msg("Describe a task, a bug or a workflow…")}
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
                                        aria-label={msg("Clear prompt")}
                                        onClick={() => {
                                            setPrompt("");
                                        }}
                                    >
                                        {msg("Clear")}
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
                                        conservativeMode
                                            ? msg("Conservative mode ON")
                                            : msg("Conservative mode OFF")
                                    }
                                    title={
                                        heuristicsOnly
                                            ? msg("Conservative mode only applies to the LLM-backed engine")
                                            : conservativeMode
                                              ? msg("Conservative mode ON")
                                              : msg("Conservative mode OFF")
                                    }
                                >
                                    <span aria-hidden="true" />
                                    <span className="flex flex-col items-start leading-none">
                                        <span>{msg("Conservative")}</span>
                                        <span className="mt-1 text-[10px] font-normal opacity-75">
                                            {conservativeMode
                                                ? msg("Keep the original intent")
                                                : msg("Allow more rewriting")}
                                        </span>
                                    </span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setHeuristicsOnly((prev) => !prev)}
                                    role="switch"
                                    aria-checked={heuristicsOnly}
                                    aria-label={msg("Rules only")}
                                    aria-describedby="compiler-engine-note"
                                    title={msg("Use server rules without sending the brief to a model")}
                                >
                                    <span aria-hidden="true" />
                                    <span className="flex flex-col items-start leading-none">
                                        <span>{msg("Rules only")}</span>
                                        <span id="compiler-engine-note" className="mt-1">
                                            {heuristicsOnly
                                                ? msg("No model call")
                                                : model
                                                  ? msg("Using selected model")
                                                  : serverCompiler
                                                    ? msg("OpenRouter · may use credits")
                                                    : available
                                                      ? msg("No model selected")
                                                      : msg("No model connected")}
                                        </span>
                                    </span>
                                </button>
                            </div>
                            {available && !heuristicsOnly && (
                                <div className="st-stack pc-compiler-model">
                                    <label className="st-field">
                                        {msg("Compiler model")}
                                        <select
                                            aria-label={msg("Compiler model")}
                                            disabled={loading}
                                            value={selectedModel}
                                            onChange={(e) => chooseModel(e.target.value)}
                                        >
                                            <option value="">
                                                {serverCompiler
                                                    ? msg("Server default · OpenRouter")
                                                    : msg("Rules · No model call")}
                                            </option>
                                            <ModelOptions models={models} />
                                        </select>
                                    </label>
                                    {model && (
                                        <p className="st-muted">
                                            {msg(
                                                "One model request includes the prompt, context and skill. Check for private data first.",
                                            )}
                                        </p>
                                    )}
                                    <PlanUsage ids={[selectedModel]} />
                                </div>
                            )}
                            <div className="flex flex-col gap-4">
                                {contextAttached && indexStats && indexStats.docs > 0 && (
                                    <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300 animate-fade-in shadow-lg shadow-emerald-950/20">
                                        <div className="flex items-center gap-2">
                                            <span className="relative flex h-2 w-2">
                                                <span hidden></span>
                                                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                                            </span>
                                            <span className="font-semibold tracking-wide uppercase text-[10px]">
                                                {msg("RAG Context Active")}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="font-mono text-[10px] bg-emerald-500/20 px-2 py-0.5 rounded-md text-emerald-200">
                                                {indexStats.docs}{" "}
                                                {indexStats.docs === 1 ? msg("doc") : msg("docs")}{" "}
                                                {msg("attached")}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={detachContext}
                                                className="rounded-md border border-emerald-500/30 bg-black/20 px-2 py-0.5 text-[10px] font-medium text-emerald-100 transition-colors hover:bg-emerald-500/20"
                                            >
                                                {msg("Detach")}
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
                                        !prompt.trim()
                                            ? msg("Enter a prompt first to compile")
                                            : msg("Compile Prompt")
                                    }
                                    className="st-btn primary pc-submit"
                                >
                                    {loading ? (
                                        <span aria-live="polite">{msg("Compiling…")}</span>
                                    ) : (
                                        <>
                                            {msg("Compile Prompt")} <ArrowRight />{" "}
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

                            {!!lastError && !loading && retryCurrent && (
                                <button
                                    type="button"
                                    aria-label={msg("Retry compile")}
                                    className="st-btn"
                                    onClick={retryCurrent}
                                >
                                    {msg("Retry")}
                                </button>
                            )}
                            <details className="st-details pc-rag">
                                <summary>
                                    <Layers3 />
                                    {msg("Context library")} {contextAttached ? msg("· attached") : ""}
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
                            <h2>
                                <TextAlignStart />
                                {msg("Output")}
                            </h2>
                            <span className="st-count" role="status">
                                <span key={outputStatus} className="pc-swap">
                                    {outputStatus}
                                </span>
                            </span>
                        </div>
                        {/* ── Compiler Output View ── */}
                        {!!lastError && !loading ? (
                            <CompilerErrorState
                                error={lastError}
                                onRetry={retryCurrent}
                                usedModel={!!submitted?.engine}
                            />
                        ) : loading ? (
                            <OutputSkeleton />
                        ) : result ? (
                            <CompilerOutput
                                result={result}
                                prompt={prompt}
                                allowModel={useLlm}
                                model={useLlm ? model : undefined}
                                benchmark={handleBenchmarkThisPrompt}
                                buildPack={handleBuildAgentPack}
                                optimize={handleSendToOptimizer}
                            />
                        ) : (
                            <div className="pc-empty">
                                <InputGuide section={section} hasPrompt={!!prompt.trim()} />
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
                                                aria-label={msg("or try an example")}
                                                title={msg("Compile the sample with server rules only")}
                                            >
                                                <Terminal aria-hidden />
                                                {msg("Run a local example")}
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
                                        {msg("GitHub issue → implementation brief")}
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
                                        {msg("PR description → review checklist")}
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
                                        {msg("Spec → implementation plan")}
                                        <ArrowRight size={14} aria-hidden />
                                    </button>
                                </div>
                                <div className="pc-legend">
                                    <h3>{msg("Readiness checks")}</h3>
                                    <ul>
                                        {READINESS_LEGEND.map(({ verdict, label }) => (
                                            <li key={verdict}>
                                                <strong>
                                                    <i aria-hidden className={VERDICT_META[verdict].dot} />
                                                    {msg(label)}
                                                </strong>
                                                <span>{msg(VERDICT_META[verdict].meaning)}</span>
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
