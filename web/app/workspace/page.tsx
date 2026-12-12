"use client";

import { Message, useMessages } from "@/lib/i18n/Language";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
    ArrowUpRight,
    ChevronRight,
    Clock3,
    Download,
    FileText,
    GitCompareArrows,
    GitBranch,
    GitCommitHorizontal,
    Github,
    GitPullRequest,
    Layers3,
    NotebookPen,
    Plus,
    Save,
    Trash2,
    Upload,
    FileSliders,
} from "lucide-react";
import { toast } from "sonner";
import { readReview, type Activity } from "@/lib/lab/contracts";
import { conclusions } from "@/lib/lab/experiment";
import { evidenceAcrossTasks, normalizedRepo } from "@/lib/lab/evidence";
import { draftQuestions, manualDraft, starterChecks } from "@/lib/lab/advisor";
import EvidenceTable from "./EvidenceTable";
import {
    backupJSON,
    restoreRecords,
    deleteRecord,
    emptyWorkspace,
    fromWorkspace,
    handOff,
    identity,
    readRecords,
    saveRecord,
    takeBridge,
    type RecordItem,
    type Workspace,
} from "@/lib/lab/records";
import type { ProjectBrief } from "@/lib/projects";
import ContractEditor from "../components/ContractEditor";
import { Assistant, StudioHeader, useServerFeatures } from "../components/Studio";
import { useProjects } from "../hooks/useProjects";
import { LoadText } from "../lab/Setup";
import Configuration from "./Configuration";
import { downloadFile } from "../lib/downloadFile";
import { conditionLabel, fromLabel } from "../lab/labels";

function fromBrief(p: ProjectBrief): Workspace {
    const w = emptyWorkspace();
    return {
        ...w,
        project: p.id,
        context: [p.name, p.projectType, p.stack, p.rules].filter(Boolean).join("\n"),
        contract: { ...w.contract, goal: p.goal },
    };
}
function demo() {
    return {
        ...emptyWorkspace(),
        repo: "madara88645/Compiler",
        context:
            "Compiler uses FastAPI and Next.js. Run web checks from web/ with npm run test and npm run build.",
        skill: "Compare the observed behavior before and after the change. Quote the test result and flag any failure instead of assuming success.",
        notes: "Example task. Verify the command names in the manifest first.",
        contract: {
            goal: "Clarify how to run the frontend test suite in README.md.",
            allowed: "README.md",
            protectedPaths: "app/\napi/",
            criteria:
                "The instructions mention the correct working directory.\nThe test script exists in web/package.json.",
        },
    };
}

export default function WorkspacePage() {
    const msg = useMessages();
    const router = useRouter();
    const { projects, ready } = useProjects();
    const [w, set] = useState(emptyWorkspace);
    const [records, setRecords] = useState<RecordItem[]>([]);
    const [filter, setFilter] = useState("");
    const [activity, setActivity] = useState<Activity>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [storageError, setStorageError] = useState(false);
    const [dirty, setDirty] = useState(false);
    const loaded = useRef(false);
    const { enabled, models } = useServerFeatures();
    const controller = useRef<AbortController | null>(null);
    function refresh() {
        try {
            setRecords(readRecords());
            setStorageError(false);
        } catch {
            setStorageError(true);
        }
    }
    useEffect(() => {
        const update = () => refresh();
        queueMicrotask(update);
        window.addEventListener("storage", update);
        return () => {
            window.removeEventListener("storage", update);
            controller.current?.abort();
        };
    }, []);
    useEffect(() => {
        if (!ready || loaded.current) return;
        loaded.current = true;
        try {
            const bridge = takeBridge("workspace");
            const p = projects.find((p) => p.id === new URLSearchParams(location.search).get("project"));
            if (bridge?.to === "workspace") queueMicrotask(() => set(bridge.workspace));
            else if (p)
                queueMicrotask(() => {
                    set(fromBrief(p));
                    setFilter(p.id);
                });
            if (location.hash === "#memory")
                requestAnimationFrame(() => document.getElementById("memory")?.scrollIntoView());
        } catch {
            toast.error(<Message>The task could not be restored.</Message>);
        }
    }, [ready, projects]);
    const edit = (change: Partial<Workspace>) => {
        set({ ...w, ...change });
        setDirty(true);
    };
    const current = projects.find((p) => p.id === w.project);
    function replace(next: Workspace) {
        if (
            dirty &&
            !window.confirm(
                msg("Replace the unsaved workspace? Save a snapshot first to keep the current version."),
            )
        )
            return;
        set(next);
        setActivity(undefined);
        setFilter(next.project);
        setDirty(false);
        setError("");
        document.getElementById("workspace-start")?.scrollIntoView();
    }
    function save() {
        const title =
            w.contract.goal.trim() || w.notes.trim() || w.context.trim() || w.repo.trim() || w.skill.trim();
        if (!title) {
            toast.error(msg("Add a task, repository or note first."));
            return;
        }
        try {
            saveRecord({
                ...identity(),
                kind: "workspace",
                title: title.slice(0, 100),
                project: w.project,
                payload: w,
            });
            refresh();
            setDirty(false);
            toast.success(msg("Saved a local snapshot."));
        } catch {
            toast.error(msg("Unable to save. Check browser storage or remove an older snapshot."));
        }
    }
    function remove(id: string) {
        if (!window.confirm(msg("Delete this snapshot from this browser?"))) return;
        try {
            deleteRecord(id);
            refresh();
        } catch {
            toast.error(msg("Unable to delete the snapshot."));
        }
    }
    async function restore(file?: File) {
        if (!file) return;
        try {
            if (file.size > 24_000_000) throw Error("Choose a backup under 24 MB.");
            const added = restoreRecords(await file.text());
            setFilter("");
            refresh();
            toast.success(
                added
                    ? msg("Restored {count} snapshot(s).", { count: added })
                    : msg("All snapshots already exist."),
            );
        } catch (error) {
            toast.error(
                msg(
                    error instanceof Error && !(error instanceof DOMException)
                        ? error.message
                        : "Check storage space. The backup was not applied.",
                ),
            );
        }
    }
    function pin() {
        const stamp = identity();
        const next = { ...w, pinned: { ...stamp, contract: w.contract } };
        try {
            saveRecord({
                ...stamp,
                kind: "workspace",
                title: "Pinned · " + w.contract.goal.slice(0, 90),
                project: w.project,
                payload: next,
            });
            set(next);
            refresh();
            setDirty(false);
            toast.success(msg("Task version saved."));
        } catch {
            toast.error(msg("Could not save the task version. Check browser storage."));
        }
    }
    function go(to: "lab" | "review", item?: RecordItem) {
        try {
            const target =
                to === "review"
                    ? handOff({ to, workspace: w })
                    : item?.kind === "run"
                      ? handOff({ to, ...item.payload })
                      : handOff({ to, input: fromWorkspace(w), origin: w });
            router.push(target);
        } catch {
            toast.error(msg("Browser session storage is unavailable."));
        }
    }
    async function fetchActivity() {
        const c = new AbortController();
        controller.current = c;
        setError("");
        setBusy(true);
        setActivity(undefined);
        try {
            const response = await readReview<Activity>("activity", { repository: w.repo }, c.signal);
            setActivity(response);
        } catch (e) {
            if (!c.signal.aborted) setError((e as Error).message);
        } finally {
            if (!c.signal.aborted) setBusy(false);
        }
    }
    const recent = activity?.commits[0];
    const visible = useMemo(() => records.filter((r) => !filter || r.project === filter), [records, filter]);
    const evidence = useMemo(() => evidenceAcrossTasks(visible), [visible]);
    const historyTip = evidence.find(
        (row) =>
            (w.project || w.repo.trim()) &&
            row.project === w.project &&
            row.origin === normalizedRepo(w.repo) &&
            row.count >= 2 &&
            row.mean !== 0,
    );
    const since = records.find(
        (r) => r.kind === "workspace" && w.repo && r.payload.repo === w.repo && r.project === w.project,
    );
    const changes =
        activity?.commits.filter((c) => !since || Date.parse(c.date) > Date.parse(since.date)) ?? [];
    const tips = [
        ...(historyTip
            ? [
                  msg(
                      "{agent} · {label} helped on {helped} of {count} saved tasks ({mean} pp on average). Check the task mix before reusing this setup.",
                      {
                          agent: fromLabel(historyTip.agent),
                          label: conditionLabel(msg, historyTip.label),
                          helped: historyTip.helped,
                          count: historyTip.count,
                          mean: (historyTip.mean > 0 ? "+" : "") + historyTip.mean,
                      },
                  ),
              ]
            : []),
        recent
            ? msg("Latest commit · {title}.", { title: recent.title }) +
              (since
                  ? " " +
                    msg("{count} of the last six commits are newer than your snapshot.", {
                        count: changes.length,
                    })
                  : "")
            : "Load a public repository to see recent activity.",
        !w.contract.allowed.trim()
            ? "Define the files an agent may edit."
            : "Compare the task with a PR in Review center.",
        !w.contract.criteria.trim()
            ? "Add a measurable acceptance criterion."
            : "Run your criteria as manual checks in Agent Lab.",
    ];
    return (
        <main className="st" id="workspace-start">
            <StudioHeader name="Project memory">
                <Link href="/agentic-coding" className="st-btn quiet">
                    {msg("Project briefs")}
                    <ArrowUpRight />
                </Link>
                <Assistant
                    models={models}
                    enabled={enabled}
                    tips={tips}
                    context={JSON.stringify({ workspace: w, activity })}
                    initial={msg(
                        "What changed, what is still unknown, and what should my next focused task be?",
                    )}
                    actions={[
                        {
                            name: "Draft task",
                            question:
                                "Propose one concrete next task based on verified repository facts and the current notes. Return only the task, in the language of the notes.",
                            button: "Set task",
                            apply: (text) => edit({ contract: { ...w.contract, goal: text } }),
                        },
                        {
                            name: "Draft checks",
                            question: draftQuestions.checks,
                            button: w.contract.criteria ? "Replace criteria" : "Add criteria",
                            local: starterChecks(w.contract.goal),
                            apply: (text) => {
                                const checks = manualDraft(text);
                                if (!checks) throw Error("Use 1–12 short checks.");
                                edit({ contract: { ...w.contract, criteria: checks.replace(/^\? /gm, "") } });
                            },
                        },
                        {
                            name: "Draft skill",
                            question: draftQuestions.skill,
                            button: w.skill ? "Replace skill" : "Add skill",
                            apply: (text) => edit({ skill: text, skillSet: undefined }),
                        },
                    ]}
                />
            </StudioHeader>
            <div className="st-page">
                <div className="st-intro">
                    <div>
                        <h1>{msg("Project memory")}</h1>
                        <p>
                            {msg("Resume a project, define a task and prepare instructions for your agents.")}
                        </p>
                    </div>
                    <div className="st-flex">
                        <button className="st-btn" disabled={busy} onClick={() => replace(demo())}>
                            {msg("Example")}
                        </button>
                        <button className="st-btn primary" onClick={save}>
                            <Save />
                            {msg("Save snapshot")}
                        </button>
                    </div>
                </div>
                <div className="st-grid wk-grid">
                    <div className="st-stack">
                        <section className="st-card">
                            <div className="st-card-head">
                                <h2>
                                    <GitBranch />
                                    {msg("Project")}
                                </h2>
                                <button
                                    className="st-btn quiet"
                                    disabled={busy}
                                    onClick={() => replace(emptyWorkspace())}
                                >
                                    <Plus />
                                    {msg("New")}
                                </button>
                            </div>
                            <div className="st-stack">
                                <label className="st-field">
                                    {msg("Saved brief")}
                                    <select
                                        disabled={!ready || busy}
                                        value={w.project}
                                        onChange={(e) => {
                                            const p = projects.find((p) => p.id === e.target.value);
                                            replace(p ? fromBrief(p) : emptyWorkspace());
                                        }}
                                    >
                                        <option value="">{msg("Standalone workspace")}</option>
                                        {w.project && !current && (
                                            <option value={w.project}>{w.project}</option>
                                        )}
                                        {projects.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.name}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label className="st-field">
                                    {msg("Public GitHub repository")}
                                    <input
                                        disabled={busy}
                                        maxLength={180}
                                        placeholder={msg("owner/repository")}
                                        value={w.repo}
                                        onChange={(e) => {
                                            edit({ repo: e.target.value });
                                            setActivity(undefined);
                                            setError("");
                                        }}
                                    />
                                </label>
                                <div className="st-flex st-between">
                                    <button
                                        className="st-btn"
                                        disabled={busy || !w.repo.trim()}
                                        onClick={fetchActivity}
                                    >
                                        <Github />
                                        {busy ? msg("Reading…") : msg("Load activity")}
                                    </button>
                                    <button className="st-btn quiet link" onClick={() => go("review")}>
                                        <GitPullRequest />
                                        {msg("Review PRs")}
                                        <ChevronRight />
                                    </button>
                                </div>
                                {error && <p role="alert">{msg(error)}</p>}
                                {activity && (
                                    <div className="wk-feed st-stack">
                                        <strong>
                                            {activity.repository} · {activity.branch}
                                        </strong>
                                        {since && (
                                            <p className="st-muted">
                                                {changes.length}{" "}
                                                {msg(
                                                    "of the last six commits are newer than your saved snapshot.",
                                                )}
                                            </p>
                                        )}
                                        {activity.commits.map((c) => (
                                            <a
                                                key={c.sha}
                                                href={`https://github.com/${activity.repository}/commit/${c.sha}`}
                                                rel="noopener noreferrer"
                                                target="_blank"
                                            >
                                                <GitCommitHorizontal size={15} />
                                                <span>{c.title}</span>
                                                <small>{c.date.slice(0, 10)}</small>
                                            </a>
                                        ))}
                                        <details className="st-details">
                                            <summary>
                                                {msg("Recently updated open PRs and issues (")}
                                                {activity.items.length})
                                            </summary>
                                            {activity.items.map((item) => (
                                                <a
                                                    key={item.number}
                                                    href={`https://github.com/${activity.repository}/${item.pr ? "pull" : "issues"}/${item.number}`}
                                                    rel="noopener noreferrer"
                                                    target="_blank"
                                                >
                                                    #{item.number} {item.title}
                                                </a>
                                            ))}
                                        </details>
                                        <button
                                            className="st-btn"
                                            onClick={() => {
                                                const note = [
                                                    w.notes,
                                                    activity.repository,
                                                    ...activity.commits.map(
                                                        (c) => c.sha.slice(0, 7) + " " + c.title,
                                                    ),
                                                    ...activity.items
                                                        .slice(0, 5)
                                                        .map((p) => "#" + p.number + " " + p.title),
                                                ].join("\n");
                                                if (note.length <= 20000) edit({ notes: note });
                                                else toast.error(msg("Shorten the notes first."));
                                            }}
                                        >
                                            {msg("Append activity to notes")}
                                        </button>
                                        <p className="st-muted">
                                            {msg(
                                                "Six latest commits and up to 15 items. Activity is saved only if appended to notes.",
                                            )}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </section>
                        <section className="st-card">
                            <div className="st-card-head">
                                <h2>
                                    <Layers3 />
                                    {msg("Context & skill")}
                                </h2>
                            </div>
                            <div className="st-stack">
                                <div className="st-field">
                                    <div className="st-flex st-between">
                                        <label htmlFor="wk-context">
                                            <FileText />
                                            {msg("Project context")}
                                        </label>
                                        <LoadText onLoad={(context) => edit({ context })} />
                                    </div>
                                    <textarea
                                        id="wk-context"
                                        rows={5}
                                        maxLength={20000}
                                        value={w.context}
                                        onChange={(e) => edit({ context: e.target.value })}
                                        placeholder={msg(
                                            "Stack, repo facts, working directory and verified commands…",
                                        )}
                                    />
                                </div>
                                <div className="st-field">
                                    <div className="st-flex st-between">
                                        <label htmlFor="wk-skill">
                                            <FileSliders />
                                            {msg("Reusable skill")}
                                        </label>
                                        <LoadText onLoad={(skill) => edit({ skill })} />
                                    </div>
                                    <textarea
                                        id="wk-skill"
                                        rows={4}
                                        maxLength={20000}
                                        value={w.skill}
                                        onChange={(e) => edit({ skill: e.target.value })}
                                        placeholder={msg("Add reusable steps or paste a SKILL.md file…")}
                                    />
                                </div>
                                <button className="st-btn primary" onClick={() => go("lab")}>
                                    <GitCompareArrows />
                                    {msg("Compare in Agent Lab")}
                                </button>
                            </div>
                        </section>
                        <section className="st-card st-stack">
                            <h2>
                                <NotebookPen />
                                {msg("Decisions & next steps")}
                            </h2>
                            <textarea
                                aria-label={msg("Decisions and next steps")}
                                rows={5}
                                maxLength={20000}
                                value={w.notes}
                                onChange={(e) => edit({ notes: e.target.value })}
                                placeholder={msg("Where did you stop? What should the next session verify?")}
                            />
                            <p className="st-muted">
                                {msg(
                                    "Saved only in this browser. Notes are excluded from agent files and trials. The optional AI assistant includes them in its preview.",
                                )}
                            </p>
                            <button className="st-btn" onClick={save}>
                                <Save />
                                {msg("Save snapshot")}
                            </button>
                        </section>
                    </div>
                    <div className="st-stack">
                        <ContractEditor
                            value={w.contract}
                            change={(contract) => edit({ contract })}
                            pinned={w.pinned}
                            pin={pin}
                        />
                        <Configuration key={w.project + "|" + w.repo} workspace={w} />
                    </div>
                </div>
                <section className="st-card wk-history" id="memory">
                    <div className="st-card-head">
                        <h2>
                            <Clock3 />
                            {msg("Saved sessions")}
                        </h2>
                        <select
                            aria-label={msg("Filter history")}
                            value={filter}
                            onChange={(e) => setFilter(e.target.value)}
                        >
                            <option value="">{msg("All projects")}</option>
                            {projects.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.name}
                                </option>
                            ))}
                            {[...new Set([...records.map((r) => r.project), filter])]
                                .filter((id) => id && !projects.some((p) => p.id === id))
                                .map((id) => (
                                    <option key={id} value={id}>
                                        {id}
                                    </option>
                                ))}
                        </select>
                    </div>
                    <div className="st-stack">
                        <div className="st-flex st-between">
                            <span className="st-muted">
                                {msg("{count} / 50 local snapshots", { count: records.length })}
                            </span>
                            <div className="st-flex">
                                <button
                                    className="st-btn small"
                                    disabled={storageError || !visible.length}
                                    onClick={() =>
                                        downloadFile(
                                            backupJSON(visible),
                                            "compiler-snapshots.json",
                                            "application/json",
                                        )
                                    }
                                >
                                    <Download />
                                    {msg("Back up")} {visible.length} {msg("shown")}
                                </button>
                                <label className="st-btn small file-action">
                                    <Upload />
                                    {msg("Restore backup")}
                                    <input
                                        type="file"
                                        accept=".json"
                                        aria-label={msg("Restore snapshot backup")}
                                        onChange={(e) => {
                                            void restore(e.target.files?.[0]);
                                            e.target.value = "";
                                        }}
                                    />
                                </label>
                            </div>
                        </div>
                        <p className="st-muted">
                            {msg(
                                "Private backups include notes, prompts, replies and ratings. Restore trusted files only. Existing snapshots stay intact.",
                            )}
                        </p>
                        <EvidenceTable rows={evidence} projects={projects} />
                        {storageError ? (
                            <p role="alert">{msg("Unable to read saved sessions. Check browser storage.")}</p>
                        ) : !visible.length ? (
                            <p>{msg("Save a workspace or an experiment to resume it on this device.")}</p>
                        ) : (
                            visible.map((r) => (
                                <div className="wk-record" key={r.id}>
                                    <div>
                                        <div className="st-flex">
                                            <span className={"st-chip " + (r.kind === "run" ? "purple" : "")}>
                                                {r.kind === "run" ? msg("Experiment") : msg("Task")}
                                            </span>
                                            <span className="st-count">
                                                {new Date(r.date).toLocaleString()}
                                            </span>
                                        </div>
                                        <h3>{r.title}</h3>
                                        {r.kind === "run" &&
                                            conclusions(r.payload.input, r.payload.observations, msg).map(
                                                (c) => (
                                                    <p className="st-muted" key={c}>
                                                        {c}
                                                    </p>
                                                ),
                                            )}
                                        {r.kind === "workspace" && r.payload.notes && (
                                            <p>{r.payload.notes.slice(0, 170)}</p>
                                        )}
                                    </div>
                                    <div className="st-flex">
                                        <button
                                            className="st-btn"
                                            disabled={busy}
                                            onClick={() =>
                                                r.kind === "run" ? go("lab", r) : replace(r.payload)
                                            }
                                        >
                                            {msg("Resume")}
                                            <ChevronRight />
                                        </button>
                                        <button
                                            className="st-btn quiet"
                                            aria-label={"Delete " + r.title}
                                            onClick={() => remove(r.id)}
                                        >
                                            <Trash2 />
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </section>
            </div>
        </main>
    );
}
