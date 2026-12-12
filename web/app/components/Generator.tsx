"use client";

import { useRef, useState } from "react";
import {
    ArrowRight,
    ChevronDown,
    ClipboardList,
    FileCode2,
    FolderClosed,
    GitBranch,
    PencilLine,
    SlidersHorizontal,
} from "lucide-react";
import { apiJson, buildGeneratorApiHeaders } from "@/config";
import type {
    AgentGeneratorResponse,
    GitHubRepoContextPayload,
    SkillGeneratorResponse,
} from "@/lib/api/types";
import { assertUsableGeneratorArtifact } from "@/lib/generatorErrorArtifact";
import { formatProjectContext, type ProjectBrief } from "@/lib/projects";
import { PROFILES, STARTERS, type Draft, type DraftKind } from "@/lib/authoring";
import { withTimeout } from "@/lib/promise/withTimeout";
import WorkflowPreview from "./WorkflowPreview";
import GenerationEngine from "./GenerationEngine";
import GuideIntro from "./GuideIntro";
import { useModel } from "../components/ConnectedModels";
import { DEFAULT_AUTHOR_MODEL } from "../benchmark/modelCatalog";
import { useContextManager } from "../hooks/useContextManager";
import { StudioHeader, useServerFeatures } from "./Studio";
import ContextManager from "./ContextManager";
import GeneratorErrorState from "./GeneratorErrorState";
import ProjectContextPicker from "./ProjectContextPicker";
import RepoContextPreviewCard from "./RepoContextPreviewCard";
import GeneratedDraft from "./GeneratedDraft";
import type { ActivationSet } from "@/lib/activation";

const repoEnabled = process.env.NEXT_PUBLIC_REPO_CONTEXT_ENABLED === "true";
const defaults = {
    name: "",
    trigger: "",
    exclude: "",
    acceptance: "",
    profile: "auto",
    language: "auto",
    allow_edits: false,
};
type Fields = typeof defaults;
const inputHints = {
    name: ["File name", "For example, review-changes", 100],
    trigger: ["When to use", "Requests to review a pull request before merging", 220],
    exclude: ["When to skip", "Release notes, summaries or code changes", 190],
    acceptance: ["Acceptance check", "Each finding cites a file, line and regression test.", 250],
} as const;

function Switch({
    value,
    onChange,
    label,
    children,
}: {
    value: boolean;
    onChange: (value: boolean) => void;
    label: string;
    children: string;
}) {
    return (
        <button
            className="gen-toggle"
            aria-label={label}
            type="button"
            role="switch"
            aria-checked={value}
            onClick={() => onChange(!value)}
        >
            <span aria-hidden="true" />
            {children}
        </button>
    );
}
function BriefGuide({ kind, load }: { kind: DraftKind; load: (value: string) => void }) {
    const agent = kind === "agent";
    return (
        <div className="st-stack gen-empty">
            <GuideIntro kind={kind} title="Start with a specific task">
                {agent
                    ? "Describe the result the agent should return and what it may change."
                    : "Describe the steps to repeat, when to use them and when to skip them."}
            </GuideIntro>
            <div className="pc-examples">
                {STARTERS.map(({ task, label }, i) => {
                    const Icon = [GitBranch, FileCode2, ClipboardList][i];
                    return (
                        <button key={label} type="button" onClick={() => load(task)}>
                            <Icon />
                            {label}
                            <ArrowRight />
                        </button>
                    );
                })}
            </div>
            <div className="gen-guide">
                <h3>What you’ll get</h3>
                <dl>
                    <div>
                        <dt>Instructions</dt>
                        <dd>
                            {agent
                                ? "Role, scope, handoffs and stop conditions."
                                : "Trigger, exclusions, procedure and recovery steps."}
                        </dd>
                    </div>
                    <div>
                        <dt>Install files</dt>
                        <dd>
                            {agent
                                ? "Codex TOML, Claude Code or Copilot profiles."
                                : "A SKILL.md folder for Codex, Claude Code or Copilot."}
                        </dd>
                    </div>
                    <div>
                        <dt>Activation tests</dt>
                        <dd>Two positive cases and two similar requests to skip.</dd>
                    </div>
                </dl>
            </div>
        </div>
    );
}

type RequestedDraft = Draft & { signature: string; activation?: ActivationSet };
export default function Generator({ kind }: { kind: DraftKind }) {
    const agent = kind === "agent";
    const label = agent ? "Agent" : "Skill";
    const [task, setTask] = useState("");
    const [opts, setOpts] = useState<Fields>(defaults);
    const [project, setProject] = useState<ProjectBrief | null>(null);
    const [repoUrl, setRepoUrl] = useState("");
    const [repo, setRepo] = useState<GitHubRepoContextPayload | null>(null);
    const [savedUrl, setSavedUrl] = useState("");
    const [repoError, setRepoError] = useState("");
    const [analyzing, setAnalyzing] = useState(false);
    const [team, setTeam] = useState(false);
    const [example, setExample] = useState(false);
    const [history, setHistory] = useState<RequestedDraft[]>([]);
    const [selected, setSelected] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<unknown>(null);
    const [engine, setEngine] = useState<"local" | "model">("local");
    const { enabled: available, models } = useServerFeatures();
    const [model, setModel] = useModel(models, DEFAULT_AUTHOR_MODEL);
    const context = useContextManager();
    const running = useRef(false);
    const text = useRef<HTMLTextAreaElement>(null);
    const output = useRef<HTMLElement>(null);
    const draft = selected === null ? null : history[selected];
    const staleRepo = Boolean(repo && savedUrl !== repoUrl.trim());
    const canAnalyze = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(repoUrl.trim());
    const payload = {
        description: task.trim(),
        engine,
        ...(engine === "model" ? { model } : {}),
        ...(agent ? { multi_agent: team } : {}),
        include_example_code: example,
        enable_context_retrieval: context.contextAttached,
        ...(project ? { project_notes: formatProjectContext(project) } : {}),
        ...(repo && !staleRepo ? { repo_context: repo } : {}),
        ...Object.fromEntries(Object.entries(opts).filter(([k, v]) => v !== defaults[k as keyof Fields])),
    };
    const body = JSON.stringify(payload);
    const canRun = Boolean(task.trim()) && !busy && !analyzing && (engine === "local" || available);
    function load(value: string) {
        setTask(value);
        text.current?.focus();
    }
    async function analyze() {
        if (!canAnalyze || analyzing) return;
        setAnalyzing(true);
        setRepoError("");
        const url = repoUrl.trim();
        try {
            const res = await withTimeout(
                apiJson<GitHubRepoContextPayload>("/repo-context/github", {
                    method: "POST",
                    headers: buildGeneratorApiHeaders({ "Content-Type": "application/json" }),
                    body: JSON.stringify({ repo_url: url }),
                }),
                15000,
                "Repository analysis is taking too long. Please try again.",
            );
            setRepo(res);
            setSavedUrl(url);
        } catch (e) {
            setRepo(null);
            setRepoError(e instanceof Error ? e.message : "Repository analysis failed");
        } finally {
            setAnalyzing(false);
        }
    }
    async function generate() {
        if (!canRun || running.current) return;
        running.current = true;
        setError(null);
        setSelected(null);
        setBusy(true);
        try {
            const result = await apiJson<AgentGeneratorResponse | SkillGeneratorResponse>(
                agent ? "/agent-generator/generate" : "/skills-generator/generate",
                {
                    method: "POST",
                    headers: buildGeneratorApiHeaders({ "Content-Type": "application/json" }),
                    body,
                },
            );
            const content = agent
                ? (result as AgentGeneratorResponse).system_prompt
                : (result as SkillGeneratorResponse).skill_definition;
            if (typeof content !== "string" || !content.trim())
                throw Error(
                    `The generator returned an empty or missing ${agent ? "system prompt" : "skill definition"}. Try generating again.`,
                );
            assertUsableGeneratorArtifact(content);
            const next: RequestedDraft = {
                kind,
                team,
                content,
                task: task.trim(),
                signature: body,
                project: project?.name ?? "",
                requested: result.example_code_requested,
                present: result.example_code_present,
                warning: result.example_code_warning,
                report: result.authoring ?? undefined,
            };
            setHistory((prev) => [next, ...prev].slice(0, 5));
            setSelected(0);
        } catch (e) {
            setError(e);
        } finally {
            running.current = false;
            setBusy(false);
            if (window.innerWidth <= 760)
                requestAnimationFrame(() => output.current?.scrollIntoView({ block: "start" }));
        }
    }
    const setField = <Key extends keyof Fields>(key: Key, value: Fields[Key]) =>
        setOpts({ ...opts, [key]: value });
    return (
        <main className="st gen">
            <StudioHeader name={label + " Generator"}>
                {history.length > 0 && (
                    <select
                        aria-label="Previous results"
                        value={selected ?? ""}
                        disabled={busy}
                        onChange={(e) => {
                            setSelected(Number(e.target.value));
                            setError(null);
                        }}
                    >
                        <option value="" disabled>
                            Previous results
                        </option>
                        {history.map((d, i) => (
                            <option key={i} value={i}>
                                {i + 1} · {d.report?.name ?? d.task.slice(0, 34)}
                            </option>
                        ))}
                    </select>
                )}
            </StudioHeader>
            <div className="st-page">
                <div className="st-intro">
                    <div>
                        <h1>{label} Generator</h1>
                        <p>
                            {agent
                                ? "Define the assignment, permissions and evidence an agent should return."
                                : "Turn a recurring task into a discoverable SKILL.md and test when it should run."}
                        </p>
                    </div>
                </div>
                <div className="lab-grid">
                    <section className="st-card">
                        <div className="st-card-head">
                            <h2>
                                <PencilLine />
                                Task brief
                            </h2>
                            <button
                                className="st-btn quiet"
                                aria-label="or try an example"
                                disabled={busy}
                                onClick={() => load(STARTERS[agent ? 0 : 1].task)}
                            >
                                Use example
                            </button>
                        </div>
                        <fieldset className="st-stack gen-input" disabled={busy}>
                            <div className="st-field">
                                <div className="st-flex st-between">
                                    <label htmlFor="gen-task">{label} Description</label>
                                    <span className="st-count">{task.length} / 8000</span>
                                </div>
                                <textarea
                                    id="gen-task"
                                    ref={text}
                                    maxLength={8000}
                                    rows={7}
                                    placeholder={
                                        agent
                                            ? "Review a pull request for regressions and report findings with file and line references…"
                                            : "Check README setup instructions against the project’s install scripts…"
                                    }
                                    value={task}
                                    onChange={(e) => setTask(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                                            e.preventDefault();
                                            void generate();
                                        }
                                    }}
                                />
                            </div>
                            <div className="gen-pair">
                                <label className="st-field">
                                    Workflow
                                    <select
                                        value={opts.profile}
                                        onChange={(e) => setField("profile", e.target.value)}
                                    >
                                        {Object.entries(PROFILES).map(([key, title]) => (
                                            <option key={key} value={key}>
                                                {title}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label className="st-field">
                                    Language
                                    <select
                                        value={opts.language}
                                        onChange={(e) => setField("language", e.target.value)}
                                    >
                                        <option value="auto">Automatic</option>
                                        <option value="tr">Türkçe</option>
                                        <option value="en">English</option>
                                    </select>
                                </label>
                            </div>
                            <WorkflowPreview
                                description={task.trim()}
                                kind={kind}
                                profile={opts.profile}
                                language={opts.language}
                            />
                            <details className="st-details gen-details">
                                <summary>
                                    <SlidersHorizontal />
                                    Scope and acceptance
                                    <ChevronDown />
                                </summary>
                                <div className="st-stack">
                                    {(Object.keys(inputHints) as (keyof typeof inputHints)[]).map((key) => {
                                        const [title, hint, limit] = inputHints[key];
                                        return (
                                            <label className="st-field" key={key}>
                                                {title}
                                                <input
                                                    value={opts[key]}
                                                    onChange={(e) => setField(key, e.target.value)}
                                                    maxLength={limit}
                                                    placeholder={hint}
                                                />
                                            </label>
                                        );
                                    })}
                                    <Switch
                                        label="Allow edits"
                                        value={opts.allow_edits}
                                        onChange={(v) => setField("allow_edits", v)}
                                    >
                                        Allow scoped file edits
                                    </Switch>
                                    <p className="st-muted">
                                        Permissions also depend on the host. The draft defaults to read-only
                                        work.
                                    </p>
                                </div>
                            </details>
                            <details className="st-details gen-details">
                                <summary>
                                    <FolderClosed />
                                    Project and context{" "}
                                    {project || context.contextAttached || (repo && !staleRepo)
                                        ? "· attached"
                                        : ""}
                                    <ChevronDown />
                                </summary>
                                <div className="st-stack">
                                    <ProjectContextPicker onChange={setProject} disabled={busy} />
                                    {repoEnabled && (
                                        <>
                                            <label className="st-field">
                                                GitHub Repo URL
                                                <input
                                                    type="url"
                                                    placeholder="https://github.com/owner/repo"
                                                    value={repoUrl}
                                                    maxLength={500}
                                                    onChange={(e) => setRepoUrl(e.target.value)}
                                                />
                                            </label>
                                            <button
                                                className="st-btn"
                                                onClick={() => void analyze()}
                                                disabled={!canAnalyze || analyzing}
                                            >
                                                {analyzing ? "Reading public files…" : "Analyze Repo"}
                                            </button>
                                            {repoError && <p role="alert">{repoError}</p>}
                                            {staleRepo ? (
                                                <p>
                                                    Repo URL changed. Re-analyze to attach fresh repo context.
                                                </p>
                                            ) : (
                                                repo && (
                                                    <RepoContextPreviewCard
                                                        repoContext={repo}
                                                        accent="green"
                                                    />
                                                )
                                            )}
                                        </>
                                    )}
                                    <ContextManager
                                        context={context}
                                        onInsertContext={(value) =>
                                            setTask((prev) => [prev, value].filter(Boolean).join("\n\n"))
                                        }
                                    />
                                    <p className="st-muted">
                                        Attached reference excerpts may appear in the file. Review them before
                                        sharing.
                                    </p>
                                </div>
                            </details>
                            <div className="gen-options">
                                {agent && (
                                    <Switch label="Multi-Agent Swarm toggle" value={team} onChange={setTeam}>
                                        Independent reviewer
                                    </Switch>
                                )}
                                <Switch
                                    label="Include Example Code toggle"
                                    value={example}
                                    onChange={setExample}
                                >
                                    Example code
                                </Switch>
                            </div>
                            <div className="gen-controls">
                                <GenerationEngine
                                    models={models}
                                    engine={engine}
                                    setEngine={setEngine}
                                    model={model}
                                    setModel={setModel}
                                    available={available}
                                    localDetail={opts.allow_edits ? "Scoped edits" : "Read-only"}
                                />
                                <button
                                    type="button"
                                    title={`Generate ${label}`}
                                    className="st-btn primary gen-submit"
                                    disabled={!canRun}
                                    onClick={() => void generate()}
                                >
                                    {busy ? "Generating…" : `Generate ${label}`}
                                    <ArrowRight />
                                </button>
                            </div>
                        </fieldset>
                    </section>
                    <section className="st-card gen-output" ref={output}>
                        <div className="st-card-head">
                            <h2>
                                {draft ? (agent ? "System Prompt" : "Skill Definition") : "Draft preview"}
                            </h2>
                            <span className="st-muted" role="status">
                                {busy
                                    ? "Generating"
                                    : draft
                                      ? draft.signature !== body
                                          ? "Brief changed · previous draft"
                                          : "Ready to review"
                                      : ""}
                            </span>
                        </div>
                        {busy ? (
                            <div className="st-stack">
                                <p role="status">
                                    {agent ? "Writing agent instructions…" : "Writing skill instructions…"}
                                </p>
                            </div>
                        ) : error ? (
                            <GeneratorErrorState
                                title={label + " generation failed"}
                                error={error}
                                onRetry={() => void generate()}
                                retryLabel="Retry generation"
                                reassurance="The task brief is unchanged. You can also generate with server rules."
                            />
                        ) : draft ? (
                            <GeneratedDraft
                                key={selected}
                                draft={draft}
                                activationSet={draft.activation}
                                updateActivation={(activation) =>
                                    setHistory((prev) =>
                                        prev.map((d) => (d === draft ? { ...d, activation } : d)),
                                    )
                                }
                            />
                        ) : (
                            <BriefGuide kind={kind} load={load} />
                        )}
                    </section>
                </div>
            </div>
        </main>
    );
}
