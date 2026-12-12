"use client";

import { useMessages } from "@/lib/i18n/Language";
import { useEffect, useMemo, useState } from "react";
import { Copy, Download, FileCode2, FolderArchive, Loader2, ShieldCheck, NotebookPen, X } from "lucide-react";

import { apiJson, buildGeneratorApiHeaders, describeRequestError } from "@/config";
import GenerationEngine from "../components/GenerationEngine";
import { useModel } from "../components/ConnectedModels";
import { DEFAULT_AUTHOR_MODEL } from "../benchmark/modelCatalog";
import { StudioHeader, useServerFeatures } from "../components/Studio";
import ProjectContextPicker, { withProjectContext } from "../components/ProjectContextPicker";
import type { ProjectBrief } from "@/lib/projects";
import { showError } from "../lib/showError";
import { copyToClipboard } from "../lib/copyToClipboard";
import FileTree from "./components/FileTree";
import InstallChecklist from "./components/InstallChecklist";
import { buildInstallChecklist } from "./installChecklist";
import { buildPackZip } from "../lib/packZip";
import { agentPackProviders } from "./providerRegistry";
import type {
    AgentPackFile,
    AgentPackManifest,
    AgentPackRequest,
    AgentPackRiskMode,
    AgentPackType,
} from "./types";

const PACK_OPTIONS: { id: AgentPackType; label: string; detail: string }[] = [
    {
        id: "project-pack",
        label: "Project Pack",
        detail: "Full repo memory, settings, agents, workflow, and MCP snippet.",
    },
    {
        id: "subagent",
        label: "Subagent",
        detail: "A focused Claude subagent bundle you can drop into a repo.",
    },
    {
        id: "pr-reviewer",
        label: "PR Reviewer",
        detail: "A review-focused pack for code review, safety checks, and regressions.",
    },
    {
        id: "mcp-tool-stub",
        label: "MCP Tool Stub",
        detail: "A starter MCP tool skeleton with README notes for Claude workflows.",
    },
];

const RISK_OPTIONS: { id: AgentPackRiskMode; label: string; detail: string }[] = [
    { id: "balanced", label: "Balanced", detail: "Practical defaults with guardrails." },
    { id: "strict", label: "Strict", detail: "Tighter permissions and more defensive posture." },
];

const DEFAULT_REQUEST: AgentPackRequest = {
    project_type: "SaaS",
    stack: "FastAPI + Next.js",
    goal: "",
    pack_type: "project-pack",
    risk_mode: "balanced",
};

function bundleFiles(files: AgentPackFile[]): string {
    return files
        .map((file) => `# ${file.path}\n\n${file.content.trim()}`)
        .join("\n\n" + "=".repeat(80) + "\n\n");
}

export default function AgentPacksPage() {
    const msg = useMessages();
    const [engine, setEngine] = useState<"local" | "model">("local");
    const { enabled: available, models } = useServerFeatures();
    const [model, setModel] = useModel(models, DEFAULT_AUTHOR_MODEL);
    const provider = agentPackProviders[0];
    const [projectContext, setProjectContext] = useState<ProjectBrief | null>(null);
    const [request, setRequest] = useState<AgentPackRequest>(() => {
        if (typeof window === "undefined") {
            return DEFAULT_REQUEST;
        }
        try {
            const handoffGoal = window.localStorage.getItem("promptc_agent_pack_goal");
            return handoffGoal ? { ...DEFAULT_REQUEST, goal: handoffGoal } : DEFAULT_REQUEST;
        } catch {
            return DEFAULT_REQUEST;
        }
    });
    const [manifest, setManifest] = useState<AgentPackManifest | null>(null);
    const [selectedPath, setSelectedPath] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copiedState, setCopiedState] = useState<"single" | "all" | null>(null);
    const [downloaded, setDownloaded] = useState(false);
    const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

    // Clear the handoff key once we've read it so a stale value doesn't leak
    // into a later, unrelated visit to this page.
    useEffect(() => {
        try {
            window.localStorage.removeItem("promptc_agent_pack_goal");
        } catch {
            // ProjectContextPicker surfaces storage availability; manual export still works.
        }
    }, []);

    const requestHeaders = useMemo(
        () => buildGeneratorApiHeaders({ "Content-Type": "application/json" }),
        [],
    );

    const currentFile = useMemo(() => {
        if (!manifest) return null;
        return manifest.files.find((file) => file.path === selectedPath) ?? manifest.files[0] ?? null;
    }, [manifest, selectedPath]);

    const installChecklist = useMemo(() => {
        if (!manifest) return [];
        return buildInstallChecklist(manifest, { downloaded, msg });
    }, [manifest, downloaded, msg]);

    const handleFieldChange = <K extends keyof AgentPackRequest>(key: K, value: AgentPackRequest[K]) => {
        setRequest((prev) => ({ ...prev, [key]: value }));
    };

    const toggleChecklistItem = (id: string) => {
        setCheckedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const canGenerate = !loading && Boolean(request.goal.trim()) && (engine === "local" || available);
    const handleGenerate = async () => {
        if (!canGenerate) return;

        setLoading(true);
        setError(null);
        setManifest(null);
        setSelectedPath(null);
        setDownloaded(false);
        setCheckedIds(new Set());

        try {
            const data = await apiJson<AgentPackManifest>("/agent-packs/claude", {
                method: "POST",
                headers: requestHeaders,
                body: JSON.stringify({
                    ...request,
                    engine,
                    ...(engine === "model" ? { model } : {}),
                    project_type: projectContext?.projectType || request.project_type,
                    stack: projectContext?.stack || request.stack,
                    goal: withProjectContext(request.goal, projectContext),
                }),
            });
            setManifest(data);
            setSelectedPath(data.files[0]?.path ?? null);
        } catch (err: unknown) {
            showError(err);
            setError(describeRequestError(err, { fallback: "Failed to generate agent pack." }));
        } finally {
            setLoading(false);
        }
    };

    const handleCopyCurrent = async () => {
        if (!currentFile) return;
        const success = await copyToClipboard(currentFile.content);
        if (!success) return;
        setCopiedState("single");
        setTimeout(() => setCopiedState(null), 1800);
    };

    const handleCopyAll = async () => {
        if (!manifest) return;
        const success = await copyToClipboard(bundleFiles(manifest.files));
        if (!success) return;
        setCopiedState("all");
        setTimeout(() => setCopiedState(null), 1800);
    };

    const handleClosePreview = () => {
        setManifest(null);
        setSelectedPath(null);
        setCopiedState(null);
        setDownloaded(false);
        setCheckedIds(new Set());
    };

    const handleDownloadFile = (file: AgentPackFile) => {
        const blob = new Blob([file.content], { type: "text/plain" });
        const href = URL.createObjectURL(blob);
        const basename = file.path.split("/").pop() || "file";
        const anchor = document.createElement("a");
        anchor.href = href;
        anchor.download = basename;
        anchor.rel = "noopener";
        anchor.style.display = "none";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(href), 0);
    };

    const handleDownload = () => {
        if (!manifest || manifest.files.length === 0) return;

        setDownloading(true);
        setError(null);
        try {
            const blob = buildPackZip(manifest.files);
            const href = URL.createObjectURL(blob);
            const filename = `${manifest.download_name || "agent-pack"}.zip`;
            const anchor = document.createElement("a");
            anchor.href = href;
            anchor.download = filename;
            anchor.rel = "noopener";
            anchor.style.display = "none";
            // The anchor must be in the document for the synthetic click to trigger a
            // download in Firefox, and the object URL must outlive the click — revoking
            // it synchronously cancels the download in Chromium-based browsers.
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            setTimeout(() => URL.revokeObjectURL(href), 0);
            setDownloaded(true);
        } catch (err: unknown) {
            showError(err);
            setError(describeRequestError(err, { fallback: "Failed to download agent pack." }));
        } finally {
            setDownloading(false);
        }
    };

    return (
        <main className="pc-tool st">
            <StudioHeader name="Agent Packs">
                <a className="st-btn" href="/agentic-coding/agents">
                    {msg("Agent Generator")}
                </a>
            </StudioHeader>
            <div className="st-page">
                <div className="st-intro">
                    <div>
                        <h1>{msg("Agent Packs")}</h1>
                        <p>
                            {msg(
                                "Prepare a set of Claude configuration files for a repository. Review the bundle before installing.",
                            )}
                        </p>
                    </div>
                    <span className="st-chip">{msg("Beta")}</span>
                </div>
                <div className="st-grid">
                    <section className="st-card">
                        <div className="st-card-head">
                            <h2>{msg("Project brief")}</h2>
                            {!request.goal.trim() && (
                                <button
                                    className="st-btn quiet link"
                                    type="button"
                                    onClick={() => {
                                        handleFieldChange(
                                            "goal",
                                            msg(
                                                "Review PRs for prompt leakage, unsafe settings, and missing regression tests.",
                                            ),
                                        );
                                        document.getElementById("agent-pack-goal")?.focus();
                                    }}
                                >
                                    {msg("Use example")}
                                </button>
                            )}
                        </div>
                        <div className="st-stack">
                            <ProjectContextPicker onChange={setProjectContext} disabled={loading} />
                            {projectContext && (
                                <p className="text-xs text-blue-200">
                                    {msg(
                                        "Saved project type and stack are used below when provided. Detach the project to use your manual values. Your task stays unchanged.",
                                    )}
                                </p>
                            )}
                            <div className="grid gap-3 sm:grid-cols-2">
                                <div className="flex flex-col gap-1.5">
                                    <label
                                        htmlFor="agent-pack-project-type"
                                        className="text-sm font-medium text-zinc-300"
                                    >
                                        {msg("Project Type")}
                                    </label>
                                    <p
                                        id="agent-pack-project-type-hint"
                                        className="text-xs leading-relaxed text-zinc-500"
                                    >
                                        {msg(
                                            "The kind of app you're building — this shapes the tone and sensible defaults of the generated files.",
                                        )}
                                    </p>
                                    <input
                                        id="agent-pack-project-type"
                                        aria-describedby="agent-pack-project-type-hint"
                                        value={projectContext?.projectType || request.project_type}
                                        readOnly={Boolean(projectContext?.projectType)}
                                        onChange={(event) =>
                                            handleFieldChange("project_type", event.target.value)
                                        }
                                        className="rounded-lg border border-white/10 bg-black/20 px-4 py-3 text-sm text-zinc-200 outline-none transition focus:ring-1 focus:ring-blue-500/50"
                                        placeholder={msg("SaaS, CLI, internal tool...")}
                                    />
                                </div>

                                <div className="flex flex-col gap-1.5">
                                    <label
                                        htmlFor="agent-pack-stack"
                                        className="text-sm font-medium text-zinc-300"
                                    >
                                        {msg("Stack")}
                                    </label>
                                    <p
                                        id="agent-pack-stack-hint"
                                        className="text-xs leading-relaxed text-zinc-500"
                                    >
                                        {msg(
                                            "Your main languages or frameworks, so the generated files match your setup.",
                                        )}
                                    </p>
                                    <input
                                        id="agent-pack-stack"
                                        aria-describedby="agent-pack-stack-hint"
                                        value={projectContext?.stack || request.stack}
                                        readOnly={Boolean(projectContext?.stack)}
                                        onChange={(event) => handleFieldChange("stack", event.target.value)}
                                        className="rounded-lg border border-white/10 bg-black/20 px-4 py-3 text-sm text-zinc-200 outline-none transition focus:ring-1 focus:ring-blue-500/50"
                                        placeholder={msg("React, FastAPI, Node...")}
                                    />
                                </div>
                            </div>

                            <div className="flex flex-col gap-2">
                                <label
                                    htmlFor="agent-pack-goal"
                                    className="text-sm font-medium text-zinc-300"
                                    id="agent-pack-goal-label"
                                >
                                    {msg("What should Claude do?")}
                                </label>
                                <p id="agent-pack-goal-help" className="sr-only">
                                    {msg(
                                        "Enter the primary goal, task, or role that you want the agent pack to accomplish.",
                                    )}
                                </p>
                                <div className="relative group">
                                    <textarea
                                        id="agent-pack-goal"
                                        aria-labelledby="agent-pack-goal-label"
                                        aria-describedby="agent-pack-goal-help"
                                        value={request.goal}
                                        onChange={(event) => handleFieldChange("goal", event.target.value)}
                                        className="min-h-36 rounded-lg border border-white/10 bg-black/20 p-4 pr-14 font-mono text-sm leading-relaxed text-zinc-200  transition placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                                        placeholder={msg(
                                            "e.g. Review PRs for prompt leakage, unsafe settings, and missing regression tests.",
                                        )}
                                    />

                                    {request.goal && (
                                        <button
                                            type="button"
                                            onClick={() => handleFieldChange("goal", "")}
                                            className="absolute top-2 right-2 text-xs text-zinc-500 hover:text-zinc-300 bg-black/40 hover:bg-black/60 px-2 py-1 rounded transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-500/50"
                                            title={msg("Clear input")}
                                            aria-label={msg("Clear input")}
                                        >
                                            {msg("Clear")}
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div className="flex flex-col gap-2">
                                <span className="text-sm font-medium text-zinc-300">{msg("Pack Type")}</span>
                                <div className="grid gap-2" role="radiogroup" aria-label={msg("Pack Type")}>
                                    {PACK_OPTIONS.map((option) => {
                                        const active = request.pack_type === option.id;
                                        return (
                                            <button
                                                key={option.id}
                                                type="button"
                                                role="radio"
                                                aria-checked={active}
                                                onClick={() => handleFieldChange("pack_type", option.id)}
                                                className={`rounded-lg border px-4 py-3 text-left transition-all ${
                                                    active
                                                        ? "border-blue-400/50 bg-blue-500/5 text-white"
                                                        : "border-white/10 bg-white/[0.05] text-zinc-300 hover:border-white/20 hover:bg-white/[0.08]"
                                                }`}
                                            >
                                                <div className="mb-1 text-sm font-semibold">
                                                    {msg(option.label)}
                                                </div>
                                                <div className="text-xs leading-relaxed text-inherit/80">
                                                    {msg(option.detail)}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="flex flex-col gap-2">
                                <span className="text-sm font-medium text-zinc-300">{msg("Risk Mode")}</span>
                                <div
                                    className="grid gap-2 sm:grid-cols-2"
                                    role="radiogroup"
                                    aria-label={msg("Risk Mode")}
                                >
                                    {RISK_OPTIONS.map((option) => {
                                        const active = request.risk_mode === option.id;
                                        return (
                                            <button
                                                key={option.id}
                                                type="button"
                                                role="radio"
                                                aria-checked={active}
                                                onClick={() => handleFieldChange("risk_mode", option.id)}
                                                className={`rounded-lg border px-4 py-3 text-left transition-all ${
                                                    active
                                                        ? "border-blue-400/40 bg-blue-500/10 text-white"
                                                        : "border-white/8 bg-white/[0.02] text-zinc-400 hover:border-white/15"
                                                }`}
                                            >
                                                <div className="flex items-center gap-2 text-sm font-semibold">
                                                    {option.id === "strict" ? (
                                                        <ShieldCheck size={15} aria-hidden="true" />
                                                    ) : (
                                                        <NotebookPen size={15} aria-hidden="true" />
                                                    )}
                                                    {msg(option.label)}
                                                </div>
                                                <div className="mt-1 text-xs text-inherit/80">
                                                    {msg(option.detail)}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="gen-controls">
                                <GenerationEngine
                                    models={models}
                                    engine={engine}
                                    setEngine={setEngine}
                                    model={model}
                                    setModel={setModel}
                                    available={available}
                                    localDetail="Repository templates"
                                />
                            </div>
                            <button
                                type="button"
                                onClick={handleGenerate}
                                disabled={!canGenerate}
                                aria-busy={loading}
                                title={
                                    !request.goal.trim()
                                        ? msg("Enter a goal first to generate")
                                        : msg(provider.ctaLabel)
                                }
                                className="st-btn primary"
                            >
                                {loading ? msg("Generating...") : msg(provider.ctaLabel)}
                            </button>

                            {error && (
                                <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-300">
                                    {msg(error)}
                                </div>
                            )}
                        </div>
                    </section>

                    <section className="st-card">
                        <div className="st-card-head">
                            <h2>
                                <FolderArchive />
                                {msg("Configuration files")}
                            </h2>
                            <span className="st-muted">{provider.name}</span>
                        </div>
                        {loading ? (
                            <div
                                className="flex flex-1 flex-col items-center justify-center gap-6 p-8 text-center"
                                role="status"
                                aria-live="polite"
                            >
                                <Loader2 size={20} className="animate-spin" aria-hidden="true" />
                                <div className="max-w-sm space-y-2">
                                    <h3 className="text-lg font-medium text-zinc-200">
                                        {msg("Generating your agent pack…")}
                                    </h3>
                                    <p className="text-sm leading-relaxed text-zinc-500">
                                        {msg("Keep this tab open until the files are ready for review.")}
                                    </p>
                                </div>
                            </div>
                        ) : manifest ? (
                            <div className="flex min-h-0 flex-1 flex-col">
                                <div className="flex flex-col gap-3 border-b border-white/5 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                                    <div>
                                        <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
                                            {msg("Pack Preview")}
                                        </h2>
                                        <p className="mt-1 text-xs text-zinc-500">
                                            {manifest.files.length}{" "}
                                            {msg("files grouped for quick review, copy, or download.")}
                                        </p>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={handleCopyCurrent}
                                            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                        >
                                            <span className="sr-only" aria-live="polite">
                                                {copiedState === "single" ? msg("Copied to clipboard") : ""}
                                            </span>
                                            <Copy size={14} aria-hidden="true" />
                                            {copiedState === "single" ? msg("Copied") : msg("Copy")}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleCopyAll}
                                            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                        >
                                            <span className="sr-only" aria-live="polite">
                                                {copiedState === "all" ? msg("Copied All to clipboard") : ""}
                                            </span>
                                            <FileCode2 size={14} aria-hidden="true" />
                                            {copiedState === "all" ? msg("Copied All") : msg("Copy All")}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleDownload}
                                            disabled={downloading}
                                            aria-busy={downloading}
                                            title={
                                                downloading
                                                    ? msg("Preparing your pack for download...")
                                                    : msg("Download Pack")
                                            }
                                            className="inline-flex items-center gap-2 rounded-lg border border-blue-400/20 bg-blue-500/10 px-3 py-2 text-xs font-medium text-blue-100 transition hover:bg-blue-500/20 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                        >
                                            <Download size={14} aria-hidden="true" />
                                            {downloading ? msg("Preparing...") : msg("Download Pack")}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleClosePreview}
                                            aria-label={msg("Close pack preview")}
                                            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                        >
                                            <X size={14} aria-hidden="true" />
                                            {msg("Close")}
                                        </button>
                                    </div>
                                </div>

                                <InstallChecklist
                                    sections={installChecklist}
                                    checkedIds={checkedIds}
                                    onToggle={toggleChecklistItem}
                                    downloaded={downloaded}
                                />

                                <div className="border-b border-white/5 px-4 py-3 sm:px-6">
                                    <div className="mb-2 text-[11px] font-mono uppercase tracking-[0.2em] text-zinc-500">
                                        {msg("Files")}
                                    </div>
                                    <FileTree
                                        files={manifest.files}
                                        selectedPath={currentFile?.path ?? null}
                                        onSelect={setSelectedPath}
                                        onDownloadFile={handleDownloadFile}
                                    />
                                </div>

                                <div className="flex-1 overflow-hidden p-4 sm:p-6">
                                    <div className="relative h-full overflow-hidden rounded-lg border border-white/8 bg-black/35">
                                        <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
                                            <div className="text-xs font-medium text-zinc-300">
                                                {currentFile?.path || msg("Generated file")}
                                            </div>
                                            <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                                                {manifest.provider}
                                            </div>
                                        </div>
                                        <pre className="custom-scrollbar h-full overflow-auto p-4 pb-12 font-mono text-[11px] leading-relaxed text-zinc-300 whitespace-pre">
                                            <code>
                                                {currentFile?.content ||
                                                    msg("Choose a generated file to preview it here.")}
                                            </code>
                                        </pre>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="st-stack gen-guide">
                                <h3>{msg("Review before installing")}</h3>
                                <p>
                                    {msg(
                                        "Describe the work and select a pack. Each file will appear here with its destination in the project.",
                                    )}
                                </p>
                                <dl>
                                    <div>
                                        <dt>{msg("Instructions")}</dt>
                                        <dd>{msg("Check for conflicts with the existing project rules.")}</dd>
                                    </div>
                                    <div>
                                        <dt>{msg("Permissions")}</dt>
                                        <dd>
                                            {msg("Review writes, shell access and external connections.")}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt>{msg("Installation")}</dt>
                                        <dd>
                                            {msg("Preview each file and merge only the settings you need.")}
                                        </dd>
                                    </div>
                                </dl>
                                <p className="st-muted">
                                    {msg(
                                        "For a single role or a reusable skill, use Agent Generator or Skill Generator. Both can generate a local draft without an API key.",
                                    )}
                                </p>
                            </div>
                        )}
                    </section>
                </div>
            </div>
        </main>
    );
}
