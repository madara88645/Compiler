"use client";

import { useMessages } from "@/lib/i18n/Language";
import { useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";

import { apiJson, buildGeneratorApiHeaders } from "@/config";
import { showError } from "../lib/showError";
import { downloadFile } from "../lib/downloadFile";
import { copyToClipboard } from "../lib/copyToClipboard";
import { StudioHeader } from "../components/Studio";
import GeneratorErrorState from "../components/GeneratorErrorState";
import { reportToMarkdown } from "./markdown";
import type { PrSafetyReport, SignalStatus, Verdict } from "./types";

type Tone = "green" | "amber" | "blue" | "violet" | "zinc";

const TONE_CLASSES: Record<Tone, string> = {
    green: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
    amber: "border-amber-400/40 bg-amber-400/10 text-amber-200",
    blue: "border-sky-400/40 bg-sky-400/10 text-sky-200",
    violet: "border-violet-400/40 bg-violet-400/10 text-violet-200",
    zinc: "border-zinc-400/30 bg-zinc-400/10 text-zinc-200",
};

const DOT_CLASSES: Record<Tone, string> = {
    green: "bg-emerald-400",
    amber: "bg-amber-400",
    blue: "bg-sky-400",
    violet: "bg-violet-400",
    zinc: "bg-zinc-400",
};

const MALFORMED_RESPONSE_MESSAGE =
    "PR Safety returned an unexpected response. Try again or check your PR details.";

const VALID_VERDICTS = new Set<Verdict>(["merge", "hold", "split", "rebase"]);

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === "string");
}

// Validate the response against the existing PrSafetyReport/UI contract so a
// malformed body becomes a clean error instead of silently skipping the report.
function isValidPrSafetyReport(data: unknown): data is PrSafetyReport {
    if (!data || typeof data !== "object") {
        return false;
    }
    const report = data as Record<string, unknown>;
    if (typeof report.verdict !== "string" || !VALID_VERDICTS.has(report.verdict as Verdict)) {
        return false;
    }
    const changedFiles = report.changed_files;
    if (!changedFiles || typeof changedFiles !== "object") {
        return false;
    }
    const changed = changedFiles as Record<string, unknown>;
    if (typeof changed.total !== "number" || !Number.isFinite(changed.total)) {
        return false;
    }
    if (!Array.isArray(changed.groups)) {
        return false;
    }
    const riskyAreas = report.risky_areas;
    if (
        !riskyAreas ||
        typeof riskyAreas !== "object" ||
        typeof (riskyAreas as { status?: unknown }).status !== "string"
    ) {
        return false;
    }
    if (!Array.isArray((riskyAreas as { hits?: unknown }).hits)) {
        return false;
    }
    const testCoverage = report.test_coverage;
    if (
        !testCoverage ||
        typeof testCoverage !== "object" ||
        typeof (testCoverage as { status?: unknown }).status !== "string"
    ) {
        return false;
    }
    if (!Array.isArray((testCoverage as { gaps?: unknown }).gaps)) {
        return false;
    }
    const branchFreshness = report.branch_freshness;
    if (
        !branchFreshness ||
        typeof branchFreshness !== "object" ||
        typeof (branchFreshness as { status?: unknown }).status !== "string" ||
        !isStringArray((branchFreshness as { notes?: unknown }).notes)
    ) {
        return false;
    }
    const scopeMatch = report.scope_match;
    if (
        !scopeMatch ||
        typeof scopeMatch !== "object" ||
        typeof (scopeMatch as { status?: unknown }).status !== "string" ||
        !isStringArray((scopeMatch as { notes?: unknown }).notes)
    ) {
        return false;
    }
    return isStringArray(report.recommendations);
}

const VERDICT_VIEW: Record<Verdict, { label: string; tone: Tone; hint: string }> = {
    merge: { label: "Merge", tone: "green", hint: "No blocking safety signals detected" },
    hold: { label: "Hold", tone: "amber", hint: "Address the flagged signals before merging" },
    split: { label: "Split", tone: "blue", hint: "Break this PR into smaller, focused changes" },
    rebase: { label: "Rebase", tone: "violet", hint: "Update the branch before merging" },
};

function verdictSummary(report: PrSafetyReport): string {
    const base = VERDICT_VIEW[report.verdict].hint;
    if (report.verdict !== "hold") {
        return base;
    }

    const freshnessUnknown = report.branch_freshness.status === "unknown";
    const ciOrDeployHit = report.risky_areas.hits.some(
        (hit) => hit.category === "ci" || hit.category === "infrastructure",
    );
    if (freshnessUnknown && ciOrDeployHit) {
        return "Confirm branch freshness and CI/deploy check status before merging";
    }
    if (freshnessUnknown) {
        return "Confirm branch freshness before treating this as merge-ready";
    }
    if (ciOrDeployHit) {
        return "Confirm CI/deploy checks passed; offline analysis cannot verify pipeline status";
    }
    return base;
}

function statusTone(status: SignalStatus): Tone {
    switch (status) {
        case "ok":
            return "green";
        case "unknown":
            return "zinc";
        default:
            return "amber";
    }
}

function StatusBadge({ status }: { status: SignalStatus }) {
    const tone = statusTone(status);
    return (
        <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${TONE_CLASSES[tone]}`}
        >
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${DOT_CLASSES[tone]}`} />
            {status}
        </span>
    );
}

function SectionCard({
    title,
    status,
    children,
}: {
    title: string;
    status?: SignalStatus;
    children: React.ReactNode;
}) {
    return (
        <section className="rounded-lg border border-white/10 bg-black/20 p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
                {status ? <StatusBadge status={status} /> : null}
            </div>
            {children}
        </section>
    );
}

const EXAMPLE = {
    title: "Add password reset endpoint",
    description: "Adds POST /auth/reset to issue and consume password reset tokens.",
    changedFiles: ["app/auth/reset.py", "app/auth/tokens.py", "api/routes/auth.py"].join("\n"),
    commitsBehind: "3",
};

export default function PrSafetyPage() {
    const msg = useMessages();
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [changedFilesText, setChangedFilesText] = useState("");
    const [commitsBehindText, setCommitsBehindText] = useState("");
    const [loading, setLoading] = useState(false);
    const [report, setReport] = useState<PrSafetyReport | null>(null);
    const [lastError, setLastError] = useState<unknown>(null);
    const [copied, setCopied] = useState(false);

    const isAnalyzingRef = useRef(false);

    const parsedFiles = changedFilesText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

    const canSubmit =
        title.trim().length > 0 && description.trim().length > 0 && parsedFiles.length > 0 && !loading;

    const missingFields = [];
    if (!title.trim()) missingFields.push("Title");
    if (!description.trim()) missingFields.push("Description");
    if (parsedFiles.length === 0) missingFields.push("Changed files");
    const missingFieldsText =
        missingFields.length > 0
            ? msg("Missing: {fields}", { fields: missingFields.map((field) => msg(field)).join(", ") })
            : "";

    const parseCommitsBehind = (): number | undefined => {
        const raw = commitsBehindText.trim();
        if (raw === "") return undefined;
        const parsed = Number.parseInt(raw, 10);
        if (!Number.isFinite(parsed) || parsed < 0) return undefined;
        return parsed;
    };

    const handleAnalyze = async () => {
        if (!canSubmit || isAnalyzingRef.current) return;
        isAnalyzingRef.current = true;

        setLoading(true);
        setLastError(null);
        setReport(null);

        const commitsBehind = parseCommitsBehind();
        const body = {
            title: title.trim(),
            description: description.trim(),
            changed_files: parsedFiles,
            ...(commitsBehind === undefined ? {} : { commits_behind: commitsBehind }),
        };

        try {
            const data = await apiJson<PrSafetyReport>("/pr-safety/report", {
                method: "POST",
                headers: buildGeneratorApiHeaders({ "Content-Type": "application/json" }),
                body: JSON.stringify(body),
            });
            if (!isValidPrSafetyReport(data)) {
                throw new Error(MALFORMED_RESPONSE_MESSAGE);
            }
            setReport(data);
        } catch (e: unknown) {
            showError(e);
            setLastError(e);
        } finally {
            setLoading(false);
            isAnalyzingRef.current = false;
        }
    };

    const loadExample = () => {
        setTitle(msg(EXAMPLE.title));
        setDescription(msg(EXAMPLE.description));
        setChangedFilesText(EXAMPLE.changedFiles);
        setCommitsBehindText(EXAMPLE.commitsBehind);
        setReport(null);
        setLastError(null);
    };

    const copyMarkdown = async () => {
        if (!report) return;
        const success = await copyToClipboard(reportToMarkdown(report), {
            successMessage: "Copied report as Markdown",
        });
        if (!success) return;
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const downloadMarkdown = () => {
        if (!report) return;
        downloadFile(reportToMarkdown(report), "pr-safety-report.md", "text/markdown");
    };

    const verdictView = report ? VERDICT_VIEW[report.verdict] : null;

    return (
        <main className="pc-tool st">
            <StudioHeader name="PR Safety">
                <a className="st-btn" href="/review">
                    {msg("Review center")}
                </a>
            </StudioHeader>
            <div className="st-page">
                <div className="st-intro">
                    <div>
                        <h1>{msg("PR Safety")}</h1>
                        <p>
                            {msg(
                                "Check a pull request for missing tests, sensitive files and branch drift before merging.",
                            )}
                        </p>
                    </div>
                </div>
                <div className="st-grid">
                    <div className="st-card">
                        <div className="st-card-head">
                            <h2>{msg("Pull request")}</h2>
                            <button className="st-btn quiet link" type="button" onClick={loadExample}>
                                {msg("Load an example")}
                            </button>
                        </div>
                        <div className="st-stack">
                            <div className="flex flex-col gap-2">
                                <label
                                    htmlFor="pr-title"
                                    className="text-sm font-medium text-zinc-300"
                                    id="pr-title-label"
                                >
                                    {msg("PR Title")}
                                </label>
                                <input
                                    id="pr-title"
                                    aria-labelledby="pr-title-label"
                                    className="w-full rounded-lg border border-white/10 bg-black/20 px-4 py-2.5 text-sm text-zinc-200 transition-all placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                                    placeholder={msg("e.g. Add password reset endpoint")}
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                />
                            </div>

                            <div className="flex flex-col gap-2">
                                <label
                                    htmlFor="pr-description"
                                    className="text-sm font-medium text-zinc-300"
                                    id="pr-description-label"
                                >
                                    {msg("PR Description")}
                                </label>
                                <p id="pr-description-help" className="sr-only">
                                    {msg("What does this PR do? Paste the PR body here.")}
                                </p>
                                <div className="relative group">
                                    <textarea
                                        id="pr-description"
                                        aria-labelledby="pr-description-label"
                                        aria-describedby="pr-description-help"
                                        className="min-h-20 w-full resize-none rounded-lg border border-white/10 bg-black/20 p-3 pr-14 text-sm leading-relaxed text-zinc-200 transition-all placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                                        placeholder={msg("What does this PR do? Paste the PR body here.")}
                                        value={description}
                                        onChange={(e) => setDescription(e.target.value)}
                                    />
                                    {description && (
                                        <button
                                            type="button"
                                            onClick={() => setDescription("")}
                                            className="absolute top-2 right-2 text-xs text-zinc-500 hover:text-zinc-300 bg-black/40 hover:bg-black/60 px-2 py-1 rounded transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-500/50"
                                            title={msg("Clear input")}
                                            aria-label={msg("Clear input")}
                                        >
                                            {msg("Clear")}
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div className="flex flex-col gap-2">
                                <label
                                    htmlFor="pr-changed-files"
                                    className="text-sm font-medium text-zinc-300"
                                    id="pr-changed-files-label"
                                >
                                    {msg("Changed Files")}
                                </label>
                                <p id="pr-changed-files-help" className="text-xs text-zinc-500">
                                    {msg("One file path per line.")}
                                </p>
                                <div className="relative group">
                                    <textarea
                                        id="pr-changed-files"
                                        aria-labelledby="pr-changed-files-label"
                                        aria-describedby="pr-changed-files-help"
                                        className="min-h-32 w-full resize-none rounded-lg border border-white/10 bg-black/20 p-3 pr-14 font-mono text-xs leading-relaxed text-zinc-200 transition-all placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                                        placeholder={msg(
                                            "app/auth/login.py\napi/routes/auth.py\ntests/test_auth.py",
                                        )}
                                        value={changedFilesText}
                                        onChange={(e) => setChangedFilesText(e.target.value)}
                                    />
                                    {changedFilesText && (
                                        <button
                                            type="button"
                                            onClick={() => setChangedFilesText("")}
                                            className="absolute top-2 right-2 text-xs text-zinc-500 hover:text-zinc-300 bg-black/40 hover:bg-black/60 px-2 py-1 rounded transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-500/50"
                                            title={msg("Clear input")}
                                            aria-label={msg("Clear input")}
                                        >
                                            {msg("Clear")}
                                        </button>
                                    )}
                                </div>
                                <p className="text-[11px] text-zinc-600">
                                    {msg(
                                        parsedFiles.length === 1
                                            ? "{count} file detected"
                                            : "{count} files detected",
                                        { count: parsedFiles.length },
                                    )}
                                </p>
                            </div>

                            <div className="flex flex-col gap-2">
                                <label
                                    htmlFor="pr-commits-behind"
                                    className="text-sm font-medium text-zinc-300"
                                    id="pr-commits-behind-label"
                                >
                                    {msg("Commits Behind")}
                                </label>
                                <p id="pr-commits-behind-help" className="text-xs text-zinc-500">
                                    {msg("Optional. How many commits the branch is behind its base.")}
                                </p>
                                <input
                                    id="pr-commits-behind"
                                    aria-label={msg("Commits Behind")}
                                    aria-describedby="pr-commits-behind-help"
                                    type="number"
                                    min={0}
                                    inputMode="numeric"
                                    className="w-full rounded-lg border border-white/10 bg-black/20 px-4 py-2.5 text-sm text-zinc-200 transition-all placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                                    placeholder={msg("e.g. 12")}
                                    value={commitsBehindText}
                                    onChange={(e) => setCommitsBehindText(e.target.value)}
                                />
                            </div>

                            <button
                                type="button"
                                onClick={handleAnalyze}
                                disabled={!canSubmit}
                                aria-busy={loading}
                                title={
                                    !canSubmit ? missingFieldsText || msg("Analyze PR") : msg("Analyze PR")
                                }
                                className="st-btn primary"
                            >
                                {loading ? (
                                    <span className="animate-pulse">{msg("Analyzing PR...")}</span>
                                ) : (
                                    msg("Analyze PR")
                                )}
                            </button>
                        </div>
                    </div>
                    <div className="st-card">
                        <div className="st-card-head">
                            <h2>
                                <ShieldCheck />
                                {msg("Merge readiness")}
                            </h2>
                            <span className="st-muted">{msg("Server rules")}</span>
                        </div>
                        {loading ? (
                            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
                                <span className="text-sm font-medium text-zinc-300">
                                    {msg("Analyzing merge readiness...")}
                                </span>
                            </div>
                        ) : lastError ? (
                            <GeneratorErrorState
                                error={lastError}
                                onRetry={() => void handleAnalyze()}
                                title={msg("PR Safety analysis failed")}
                                retryLabel={msg("Retry analysis")}
                            />
                        ) : report && verdictView ? (
                            <div className="pc-reveal flex flex-col gap-4 p-4 sm:p-5">
                                {/* Verdict */}
                                <div className="flex flex-col gap-3 rounded-lg border border-white/10 bg-black/30 p-4 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                        <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                                            {msg("Verdict")}
                                        </div>
                                        <div
                                            data-testid="pr-verdict"
                                            className={`mt-1 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold uppercase tracking-wide ${TONE_CLASSES[verdictView.tone]}`}
                                        >
                                            <span
                                                aria-hidden="true"
                                                className={`h-2 w-2 rounded-full ${DOT_CLASSES[verdictView.tone]}`}
                                            />
                                            {msg(verdictView.label)}
                                        </div>
                                        <p className="mt-2 text-xs text-zinc-400">{verdictSummary(report)}</p>
                                    </div>
                                    <div className="flex flex-col items-start gap-2 sm:items-end">
                                        <div className="text-xs text-zinc-500">
                                            {msg(
                                                report.changed_files.total === 1
                                                    ? "{count} file changed"
                                                    : "{count} files changed",
                                                { count: report.changed_files.total },
                                            )}
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={copyMarkdown}
                                                aria-live="polite"
                                                className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/15 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-500"
                                            >
                                                {copied ? msg("Copied!") : msg("Copy as Markdown")}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={downloadMarkdown}
                                                className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-500"
                                            >
                                                {msg("Download .md")}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {/* Changed files */}
                                <SectionCard title={msg("Changed files")}>
                                    {report.changed_files.groups.length === 0 ? (
                                        <p className="text-xs text-zinc-500">{msg("No files provided.")}</p>
                                    ) : (
                                        <div className="flex flex-col gap-3">
                                            {report.changed_files.groups.map((group) => (
                                                <div key={group.name}>
                                                    <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-400">
                                                        {group.name}
                                                    </div>
                                                    <ul className="flex flex-col gap-0.5">
                                                        {group.files.map((file) => (
                                                            <li
                                                                key={file}
                                                                className="font-mono text-[11px] text-zinc-300"
                                                            >
                                                                {file}
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </SectionCard>

                                {/* Risky areas */}
                                <SectionCard title={msg("Risky areas")} status={report.risky_areas.status}>
                                    {report.risky_areas.hits.length === 0 ? (
                                        <p className="text-xs text-zinc-500">
                                            {msg("No risky areas detected.")}
                                        </p>
                                    ) : (
                                        <ul className="flex flex-col gap-2">
                                            {report.risky_areas.hits.map((hit) => (
                                                <li
                                                    key={`${hit.category}-${hit.file}`}
                                                    className="rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2"
                                                >
                                                    <div className="flex items-center gap-2">
                                                        <span className="rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-200">
                                                            {hit.category}
                                                        </span>
                                                        <span className="font-mono text-[11px] text-zinc-300">
                                                            {hit.file}
                                                        </span>
                                                    </div>
                                                    <p className="mt-1 text-xs text-zinc-400">{hit.reason}</p>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </SectionCard>

                                {/* Test coverage */}
                                <SectionCard
                                    title={msg("Test coverage")}
                                    status={report.test_coverage.status}
                                >
                                    {report.test_coverage.gaps.length === 0 ? (
                                        <p className="text-xs text-zinc-500">
                                            {msg(
                                                "No missing test coverage detected for changed source files.",
                                            )}
                                        </p>
                                    ) : (
                                        <ul className="flex flex-col gap-2">
                                            {report.test_coverage.gaps.map((gap) => (
                                                <li key={gap.file} className="text-xs text-zinc-300">
                                                    <span className="font-mono text-[11px] text-zinc-200">
                                                        {gap.file}
                                                    </span>
                                                    <span className="block text-zinc-500">{gap.reason}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </SectionCard>

                                {/* Branch freshness */}
                                <SectionCard
                                    title={msg("Branch freshness")}
                                    status={report.branch_freshness.status}
                                >
                                    <div className="flex flex-col gap-1">
                                        {report.branch_freshness.commits_behind !== null ? (
                                            <p className="text-xs text-zinc-300">
                                                {msg(
                                                    report.branch_freshness.commits_behind === 1
                                                        ? "{count} commit behind base"
                                                        : "{count} commits behind base",
                                                    { count: report.branch_freshness.commits_behind },
                                                )}
                                            </p>
                                        ) : null}
                                        {report.branch_freshness.notes.map((note) => (
                                            <p key={note} className="text-xs text-zinc-500">
                                                {note}
                                            </p>
                                        ))}
                                    </div>
                                </SectionCard>

                                {/* Scope match */}
                                <SectionCard title={msg("Scope match")} status={report.scope_match.status}>
                                    {report.scope_match.notes.length === 0 ? (
                                        <p className="text-xs text-zinc-500">
                                            {msg("Changed files line up with the PR title and description.")}
                                        </p>
                                    ) : (
                                        <ul className="flex flex-col gap-1">
                                            {report.scope_match.notes.map((note) => (
                                                <li key={note} className="text-xs text-zinc-400">
                                                    {note}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </SectionCard>

                                {/* Recommendations */}
                                <SectionCard title={msg("Recommendations")}>
                                    {report.recommendations.length === 0 ? (
                                        <p className="text-xs text-zinc-500">{msg("No recommendations.")}</p>
                                    ) : (
                                        <ul className="flex list-disc flex-col gap-1 pl-5">
                                            {report.recommendations.map((rec) => (
                                                <li key={rec} className="text-xs text-zinc-300">
                                                    {rec}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </SectionCard>
                            </div>
                        ) : (
                            <div className="st-stack gen-guide">
                                <h3>{msg("What the report checks")}</h3>
                                <p>
                                    {msg(
                                        "Enter a title, a description and the changed paths. The analysis runs on the server without GitHub or AI calls.",
                                    )}
                                </p>
                                <dl>
                                    <div>
                                        <dt>{msg("Scope")}</dt>
                                        <dd>{msg("Do the changed files match the stated work?")}</dd>
                                    </div>
                                    <div>
                                        <dt>{msg("Risk")}</dt>
                                        <dd>{msg("Which areas need a closer review?")}</dd>
                                    </div>
                                    <div>
                                        <dt>{msg("Tests")}</dt>
                                        <dd>{msg("Are there matching test files for code changes?")}</dd>
                                    </div>
                                    <div>
                                        <dt>{msg("Branch")}</dt>
                                        <dd>{msg("How far behind the base branch is this change?")}</dd>
                                    </div>
                                </dl>
                                <p className="st-muted">
                                    {msg(
                                        "This report uses the supplied paths and text. Check the actual diff and CI results before merging.",
                                    )}
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </main>
    );
}
