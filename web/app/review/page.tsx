"use client";

import { Message, useMessages } from "@/lib/i18n/Language";
import { useEffect, useRef, useState } from "react";
import {
    ArrowUpRight,
    Check,
    ChevronRight,
    Download,
    FileCheck2,
    Files,
    GitPullRequest,
    Github,
    ListChecks,
    RefreshCw,
    Search,
    Upload,
} from "lucide-react";
import { toast } from "sonner";
import { lines } from "@/lib/lab/experiment";
import {
    contractText,
    parseTaskJSON,
    readReview,
    reviewSummary,
    sameTask,
    scope,
    type Evidence,
    type Queue,
} from "@/lib/lab/contracts";
import { emptyWorkspace, takeBridge, type TaskVersion } from "@/lib/lab/records";
import { Assistant, Copy, Modal, StudioHeader, useServerFeatures } from "../components/Studio";
import DiffEvidence from "./DiffEvidence";
import ContractEditor from "../components/ContractEditor";
import { downloadFile } from "../lib/downloadFile";

const edit = "@@ -1 +1 @@\n-const label = 'Search';\n+const label = 'Search offline';";
const demoQueue = {
    pulls: [
        {
            number: 24,
            title: "Add an offline search label",
            files: [{ path: "web/search.ts", patch: edit }],
            behind: 0,
            ci: "passing",
        },
        {
            number: 23,
            title: "Improve search and adjust index",
            files: [
                { path: "web/search.ts", patch: edit },
                { path: "api/index.py", patch: "@@ -1 +1 @@\n-def build_index():\n+def build_cache():" },
            ],
            ci: "failing",
            behind: 2,
        },
        {
            number: 21,
            title: "perf: speed up result loading",
            files: [{ path: "web/results.ts" }],
            behind: 0,
        },
        {
            number: 20,
            title: "docs: add a shortcut to README",
            files: [{ path: "README.md", patch: "@@ -1 +1 @@\n-Open search\n+Open search with Ctrl + K" }],
            behind: 0,
            ci: "passing",
        },
    ],
};
type Source = "sample" | "file" | "github";
export default function ReviewCenter() {
    const msg = useMessages();
    const [repo, setRepo] = useState("");
    const [source, setSource] = useState<Source>("sample");
    const [queue, setQueue] = useState<Queue>();
    const [active, setActive] = useState(0);
    const [task, setTask] = useState(emptyWorkspace().contract);
    const [pinned, setPinned] = useState<TaskVersion>();
    const [draft, setDraft] = useState<Task>();
    const [ratings, setRatings] = useState<Record<number, Evidence>>({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [page, setPage] = useState(1);
    const [filter, setFilter] = useState("");
    const [modal, setModal] = useState<"task" | "import" | "">("");
    const [text, setText] = useState("");
    const { enabled, models } = useServerFeatures();
    const ctrl = useRef<AbortController | null>(null);
    const selected = queue?.results.find((r) => r.number === active);
    const current = ratings[active] ?? {};
    const result = selected && scope(task, selected);
    const summary = selected && reviewSummary(task, selected, current, pinned, queue?.repository);
    function attach(next: Task, pin?: TaskVersion) {
        if (
            Object.keys(ratings).length &&
            !window.confirm(msg("Change task version and clear existing ratings?"))
        )
            return;
        setTask(pin?.contract ?? next);
        setPinned(pin);
        setDraft(next);
        setRatings({});
    }
    useEffect(() => {
        try {
            const loaded = takeBridge("review");
            if (loaded?.to === "review")
                queueMicrotask(() => {
                    const w = loaded.workspace;
                    setTask(w.pinned?.contract ?? w.contract);
                    setPinned(w.pinned);
                    setDraft(w.contract);
                    setRepo(w.repo);
                });
        } catch {
            toast.error(<Message>Unable to restore the task.</Message>);
        }
        return () => ctrl.current?.abort();
    }, []);
    async function analyze(origin: Source, numberPage = 1) {
        if (busy) return;
        if (
            Object.keys(ratings).length &&
            !window.confirm(
                msg("Replace this review and clear manual evidence? Download it first to keep it."),
            )
        )
            return;
        const c = new AbortController();
        ctrl.current = c;
        setBusy(true);
        setError("");
        try {
            const match = /^(?:https:\/\/github.com\/)?([\w.-]+\/[\w.-]+)(?:\/pull\/(\d+))?\/?$/.exec(
                repo.trim(),
            );
            if (origin === "github" && !match)
                throw Error("Use owner/repository or a public GitHub pull request URL.");
            const payload =
                origin === "sample"
                    ? demoQueue
                    : origin === "file"
                      ? JSON.parse(text)
                      : {
                            repository: match?.[1],
                            number: match?.[2] ? Number(match[2]) : undefined,
                            page: numberPage,
                        };
            const response = await readReview<Queue>(
                origin === "github" ? "github" : "queue",
                payload,
                c.signal,
            );
            if (!Array.isArray(response.results)) throw Error("No valid queue returned.");
            setPage(numberPage);
            setSource(origin);
            setQueue(response);
            setModal("");
            setFilter("");
            setRatings({});
            setActive(response.results[0]?.number ?? 0);
        } catch (e) {
            if (!c.signal.aborted)
                setError(
                    e instanceof SyntaxError
                        ? "Paste valid JSON using the example format."
                        : (e as Error).message,
                );
        } finally {
            if (!c.signal.aborted) setBusy(false);
        }
    }
    function rate(i: number, change: Partial<Evidence[number]>) {
        setRatings({
            ...ratings,
            [active]: { ...current, [i]: { ...(current[i] ?? { status: "unknown", note: "" }), ...change } },
        });
    }
    const inspect = queue?.results.filter((row) =>
        (row.title + " " + row.number + " " + row.action + " " + row.paths.join(" "))
            .toLowerCase()
            .includes(filter.toLowerCase()),
    );
    const tips = selected
        ? [
              selected.action +
                  " · " +
                  (selected.reasons[0] ?? "Verify the diff against the requested behavior."),
              result?.status === "violated"
                  ? "Check the highlighted paths before accepting changes."
                  : "Attach a task agreement to verify scope and acceptance criteria.",
              "The review order is advisory. Check results and file paths alone cannot establish correctness.",
          ]
        : [
              "Load public PRs or try the sample queue.",
              "Use the task agreement to flag out-of-scope changes. Imported patches are analyzed on this server.",
          ];
    return (
        <main className="st">
            <StudioHeader name="Review center">
                <button className="st-btn quiet" onClick={() => setModal("task")}>
                    <FileCheck2 />
                    {task.goal ? msg("Edit task") : msg("Attach task")}
                </button>
                <label className="st-btn quiet file-action">
                    <Upload />
                    {msg("Task JSON")}
                    <input
                        type="file"
                        aria-label={msg("Import task JSON")}
                        accept=".json"
                        onChange={async (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (!f) return;
                            try {
                                if (f.size > 500000) throw Error();
                                const data = parseTaskJSON(await f.text());
                                attach(data.contract, data.pinned);
                            } catch {
                                toast.error(msg("Choose a valid task.json file under 500 KB."));
                            }
                        }}
                    />
                </label>
                <Assistant
                    models={models}
                    enabled={enabled}
                    context={JSON.stringify({ source, summary })}
                    tips={tips}
                    initial={msg("Which review evidence is missing, and what should the author do next?")}
                />
            </StudioHeader>
            <div className="st-page">
                <div className="st-intro">
                    <div>
                        <h1>{msg("Review center")}</h1>
                        <p>{msg("Find overlapping edits and check a pull request against its task.")}</p>
                    </div>
                    <button
                        className="st-btn"
                        onClick={() => {
                            setError("");
                            setModal("import");
                        }}
                    >
                        <Upload />
                        {msg("Import PRs")}
                    </button>
                </div>
                <section className="st-card st-stack review-search">
                    <form
                        className="st-flex"
                        onSubmit={(e) => {
                            e.preventDefault();
                            void analyze("github");
                        }}
                    >
                        <Github size={20} />
                        <input
                            placeholder={msg("owner/repository or GitHub PR URL")}
                            aria-label={msg("Public GitHub repository or PR URL")}
                            value={repo}
                            maxLength={180}
                            disabled={busy}
                            onChange={(e) => setRepo(e.target.value)}
                        />
                        <button className="st-btn primary" disabled={!repo.trim() || busy}>
                            <RefreshCw />
                            {busy ? msg("Analyzing…") : msg("Analyze")}
                        </button>
                        <button
                            className="st-btn"
                            type="button"
                            onClick={() => analyze("sample")}
                            disabled={busy}
                        >
                            {msg("Try sample")}
                        </button>
                    </form>
                    <p className="st-muted">
                        {msg(
                            "Public GitHub only · 12 recent PRs per page · Read-only. Files and checks may be incomplete. No auto-merge or comments.",
                        )}
                    </p>
                    {!modal && error && (
                        <p role="alert">
                            {msg(error)}
                            {queue ? " " + msg("Previous results remain visible.") : ""}
                        </p>
                    )}
                    {task.goal && (
                        <button className="st-btn quiet review-task" onClick={() => setModal("task")}>
                            <FileCheck2 />
                            {task.goal.slice(0, 120)}
                            <ChevronRight />
                        </button>
                    )}
                    {pinned && (
                        <div className="st-callout">
                            <strong>
                                {sameTask(task, pinned.contract)
                                    ? msg("Reviewing pinned task")
                                    : msg("Reviewing modified draft")}{" "}
                                · {pinned.id.slice(0, 8)}
                            </strong>
                            {draft && !sameTask(pinned.contract, draft) && (
                                <details className="st-details">
                                    <summary>{msg("The draft differs from the pinned task")}</summary>
                                    <h3>{msg("Original")}</h3>
                                    <pre>{contractText(pinned.contract)}</pre>
                                    <h3>{msg("Draft")}</h3>
                                    <pre>{contractText(draft)}</pre>
                                    <button
                                        className="st-btn"
                                        onClick={() => {
                                            if (
                                                Object.keys(ratings).length &&
                                                !window.confirm(
                                                    msg("Switch versions and clear existing ratings?"),
                                                )
                                            )
                                                return;
                                            setTask(
                                                sameTask(task, pinned.contract) ? draft : pinned.contract,
                                            );
                                            setRatings({});
                                        }}
                                    >
                                        {sameTask(task, pinned.contract)
                                            ? msg("Review draft")
                                            : msg("Review original")}
                                    </button>
                                </details>
                            )}
                        </div>
                    )}
                </section>
                {!queue ? (
                    <div className="st-grid review-start">
                        <section className="st-card st-stack">
                            <h2>
                                <GitPullRequest />
                                {msg("Review order")}
                            </h2>
                            <p>
                                {msg(
                                    "Start with failing checks, deleted definitions and sensitive files. Compare shared edits before reviewing smaller updates.",
                                )}
                            </p>
                            <button className="st-btn" onClick={() => analyze("sample")} disabled={busy}>
                                {msg("Explore four sample PRs")}
                                <ArrowUpRight />
                            </button>
                        </section>
                        <section className="st-card st-stack">
                            <h2>
                                <ListChecks />
                                {msg("Verify the original request")}
                            </h2>
                            <p>
                                {msg(
                                    "Define allowed and protected paths, then record evidence for each acceptance criterion. The follow-up brief includes anything still unknown.",
                                )}
                            </p>
                            <button className="st-btn" onClick={() => setModal("task")}>
                                {msg("Set up task")}
                                <ChevronRight />
                            </button>
                        </section>
                    </div>
                ) : (
                    <>
                        <div className="st-flex st-between review-heading">
                            <strong>
                                {queue.repository ??
                                    (source === "sample" ? msg("Sample queue") : msg("Imported PRs"))}{" "}
                                · {queue.results.length} {msg("PRs")}
                            </strong>
                            {source === "github" && (
                                <div className="st-flex">
                                    {page > 1 && (
                                        <button
                                            className="st-btn"
                                            disabled={busy}
                                            onClick={() => analyze("github", page - 1)}
                                        >
                                            {msg("Previous")}
                                        </button>
                                    )}
                                    {queue.more && (
                                        <button
                                            className="st-btn"
                                            disabled={busy}
                                            onClick={() => analyze("github", page + 1)}
                                        >
                                            {msg("Next page")}
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                        {!queue.results.length ? (
                            <p>{msg("No open pull requests on this page.")}</p>
                        ) : (
                            <div className="st-grid review-grid pc-reveal">
                                <section className="st-card">
                                    <div className="st-card-head">
                                        <h2>
                                            <GitPullRequest />
                                            {msg("Queue")}
                                        </h2>
                                        <span className="st-count">{msg("Advisory")}</span>
                                    </div>
                                    <div className="st-stack">
                                        <label className="st-flex">
                                            <Search size={16} />
                                            <input
                                                aria-label={msg("Filter PRs")}
                                                placeholder={msg("Search number, path or title")}
                                                value={filter}
                                                onChange={(e) => setFilter(e.target.value)}
                                            />
                                        </label>
                                        <div className="review-items">
                                            {inspect?.map((p) => (
                                                <button
                                                    key={p.number}
                                                    aria-pressed={active === p.number}
                                                    onClick={() => setActive(p.number)}
                                                >
                                                    <div className="st-flex st-between">
                                                        <span
                                                            className={
                                                                "st-chip " +
                                                                (p.action === "Inspect first"
                                                                    ? "red"
                                                                    : p.action === "Compare edits"
                                                                      ? "purple"
                                                                      : p.action === "Check evidence"
                                                                        ? "gold"
                                                                        : "")
                                                            }
                                                        >
                                                            {p.action}
                                                        </span>
                                                        <span className="st-count">#{p.number}</span>
                                                    </div>
                                                    <strong>{p.title}</strong>
                                                    <span className="st-muted">
                                                        {p.draft ? msg("Draft ·") + " " : ""}
                                                        {p.paths.length} {msg("paths · Checks")} {p.ci}
                                                    </span>
                                                </button>
                                            ))}
                                            {!inspect?.length && <p>{msg("No matches.")}</p>}
                                        </div>
                                    </div>
                                </section>
                                {selected && result && summary && (
                                    <section className="st-card">
                                        <div className="st-card-head">
                                            <h2>
                                                <Files />
                                                {msg("PR #")}
                                                {active}
                                            </h2>
                                            {queue.repository && (
                                                <a
                                                    className="st-btn quiet"
                                                    href={`https://github.com/${queue.repository}/pull/${active}/files`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                >
                                                    {msg("Open diff")}
                                                    <ArrowUpRight />
                                                </a>
                                            )}
                                        </div>
                                        <div className="st-stack">
                                            <h2>{selected.title}</h2>
                                            <div className="st-flex">
                                                <span className="st-chip">
                                                    {msg("Checks ·")} {selected.ci}
                                                </span>
                                                <span className="st-chip purple">
                                                    {msg("Review signal ·")}{" "}
                                                    {result.status === "violated"
                                                        ? msg("hold")
                                                        : selected.verdict}
                                                </span>
                                                <span
                                                    className={
                                                        "st-chip " +
                                                        (result.status === "violated"
                                                            ? "red"
                                                            : result.status === "unknown"
                                                              ? "gold"
                                                              : "")
                                                    }
                                                >
                                                    {msg("Scope ·")} {result.status}
                                                </span>
                                                <span className="st-chip purple">
                                                    {selected.behind == null
                                                        ? msg("Base unknown")
                                                        : selected.behind === 0
                                                          ? msg("Up to date")
                                                          : msg("{count} commits behind", {
                                                                count: selected.behind,
                                                            })}
                                                </span>
                                            </div>
                                            <p className="st-muted">
                                                {msg(
                                                    "Review signals use file paths, draft state, reported checks and scope. Verify task evidence before deciding.",
                                                )}
                                            </p>
                                            {result.invalid && (
                                                <p role="alert">
                                                    {msg(
                                                        "Use exact repository paths or directories ending in /. Unsupported patterns prevent a scope match.",
                                                    )}
                                                </p>
                                            )}
                                            <DiffEvidence
                                                key={selected.number}
                                                pull={selected}
                                                repo={queue.repository}
                                                result={result}
                                                go={(number) => {
                                                    setFilter("");
                                                    setActive(number);
                                                }}
                                            />
                                            <div className="st-flex st-between">
                                                <h3>
                                                    <ListChecks />
                                                    {msg("Acceptance evidence")}
                                                </h3>
                                                <button
                                                    className="st-btn small"
                                                    onClick={() => setModal("task")}
                                                >
                                                    {msg("Edit task")}
                                                </button>
                                            </div>
                                            {!task.criteria.trim() && (
                                                <p className="st-muted">
                                                    {msg(
                                                        "Add acceptance criteria to record test results or other evidence.",
                                                    )}
                                                </p>
                                            )}
                                            {lines(task.criteria).map((criterion, i) => (
                                                <div key={i} className="st-field">
                                                    <div className="st-flex st-between">
                                                        <span>{criterion}</span>
                                                        <select
                                                            aria-label={msg("Decision {index}", {
                                                                index: i + 1,
                                                            })}
                                                            value={current[i]?.status ?? "unknown"}
                                                            onChange={(e) =>
                                                                rate(i, {
                                                                    status: e.target
                                                                        .value as Evidence[number]["status"],
                                                                })
                                                            }
                                                        >
                                                            <option value="unknown">{msg("Unknown")}</option>
                                                            <option value="pass">{msg("Pass")}</option>
                                                            <option value="fail">{msg("Fail")}</option>
                                                        </select>
                                                    </div>
                                                    <input
                                                        aria-label={msg("Evidence {index}", { index: i + 1 })}
                                                        maxLength={600}
                                                        placeholder={msg(
                                                            "Add a test result or file reference…",
                                                        )}
                                                        value={current[i]?.note ?? ""}
                                                        onChange={(e) => rate(i, { note: e.target.value })}
                                                    />
                                                    {current[i] &&
                                                        current[i].status !== "unknown" &&
                                                        !current[i].note.trim() && (
                                                            <span className="st-muted">
                                                                {msg("Without evidence this stays unknown.")}
                                                            </span>
                                                        )}
                                                </div>
                                            ))}
                                            <details className="st-details">
                                                <summary>{msg("Preview follow-up")}</summary>
                                                <pre>{summary}</pre>
                                            </details>
                                            <div className="st-flex st-between">
                                                <Copy text={summary} label={msg("Copy follow-up")} />
                                                <button
                                                    className="st-btn primary"
                                                    onClick={() =>
                                                        downloadFile(
                                                            summary,
                                                            "review-" + active + ".md",
                                                            "text/markdown",
                                                        )
                                                    }
                                                >
                                                    <Download />
                                                    {msg("Review")}
                                                </button>
                                            </div>
                                            <p className="st-muted">
                                                {msg(
                                                    "Keep a copy before leaving. Review notes stay in this tab until navigation or reload.",
                                                )}
                                            </p>
                                        </div>
                                    </section>
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>
            {modal === "task" && (
                <TaskDialog
                    value={task}
                    close={() => setModal("")}
                    save={(next) => {
                        if (JSON.stringify(task) !== JSON.stringify(next)) {
                            if (
                                Object.keys(ratings).length &&
                                !window.confirm(
                                    msg("Changing this task clears the current ratings. Continue?"),
                                )
                            )
                                return;
                            setTask(next);
                            setDraft(next);
                            setRatings({});
                        }
                        setModal("");
                    }}
                />
            )}
            {modal === "import" && (
                <Modal title={msg("Import pull requests")} close={() => setModal("")}>
                    <div className="st-stack">
                        <p>
                            {msg(
                                "Paste up to 12 PRs with file paths and optional patches. Remove secrets. The queue is analyzed on this server without an AI call.",
                            )}
                        </p>
                        <textarea
                            aria-label={msg("PR JSON")}
                            rows={9}
                            maxLength={1000000}
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                            placeholder={msg(
                                '{"pulls":[{"number":1,"title":"…","files":[{"path":"README.md"}]}]}',
                            )}
                        />
                        <div className="st-flex">
                            <button
                                className="st-btn"
                                onClick={() => setText(JSON.stringify(demoQueue, null, 2))}
                            >
                                {msg("Load format")}
                            </button>
                            <label className="st-btn file-action">
                                <Upload />
                                JSON
                                <input
                                    type="file"
                                    accept=".json"
                                    aria-label={msg("Load PR JSON")}
                                    onChange={async (e) => {
                                        const f = e.target.files?.[0];
                                        if (f && f.size <= 1000000) setText(await f.text());
                                        else setError("Choose JSON under 1 MB.");
                                    }}
                                />
                            </label>
                            <button
                                className="st-btn primary"
                                disabled={busy || !text.trim()}
                                onClick={() => analyze("file")}
                            >
                                <Check />
                                {msg("Analyze file")}
                            </button>
                        </div>
                        {error && <p role="alert">{msg(error)}</p>}
                    </div>
                </Modal>
            )}
        </main>
    );
}
type Task = ReturnType<typeof emptyWorkspace>["contract"];
function TaskDialog({ value, close, save }: { value: Task; close: () => void; save: (v: Task) => void }) {
    const msg = useMessages();
    const [draft, set] = useState(value);
    return (
        <Modal title={msg("Review scope")} close={close}>
            <div className="st-stack">
                <ContractEditor value={draft} change={set} />
                <button className="st-btn primary" onClick={() => save(draft)}>
                    {msg("Apply to queue")}
                </button>
            </div>
        </Modal>
    );
}
