import { skillDocuments } from "./skillFiles";
import { lines } from "./experiment";
import {
    validContract,
    validVersion,
    workspaceSkills,
    type Contract,
    type TaskVersion,
    type Workspace,
} from "./records";

export type PullResult = {
    matching?: number[];
    behind?: number | null;
    anchors?: Record<string, string>;
    diffIds?: Record<string, string>;
    removedDefinitions?: { path: string; symbol: string; line: number | null }[];
    number: number;
    title: string;
    head: string | null;
    action: string;
    reasons: string[];
    paths: string[];
    draft: boolean;
    tests: string[];
    complete: boolean;
    ci: "unknown" | "passing" | "pending" | "failing";
    verdict: string;
    related: { number: number; path: string; sameEdit: boolean }[];
};
export type Queue = { repository: string | null; more: boolean; results: PullResult[] };
export function diffUrl(repo: string | null, pull: PullResult, path: string, anchor?: string) {
    const id = pull.diffIds?.[path];
    if (!repo || !id || !/^[a-f0-9]{64}$/.test(id)) return null;
    const line =
        typeof anchor === "string" && /^[+-][1-9]\d*$/.test(anchor)
            ? (anchor[0] === "-" ? "L" : "R") + anchor.slice(1)
            : "";
    return `https://github.com/${repo}/pull/${pull.number}/files#diff-${id}${line}`;
}
export type Activity = {
    repository: string;
    branch: string;
    language: string | null;
    description: string;
    commits: { sha: string; title: string; date: string }[];
    items: { number: number; title: string; pr: boolean; date: string }[];
};
export type Evidence = Record<number, { status: "pass" | "fail" | "unknown"; note: string }>;

function list(title: string, value: string) {
    const items = lines(value);
    return items.length ? `## ${title}\n${items.map((s) => "- " + s).join("\n")}` : "";
}

export function contractText(task: Contract) {
    return [
        "# Task agreement",
        task.goal.trim(),
        list("Paths in scope", task.allowed),
        list("Protected paths", task.protectedPaths),
        list("Acceptance criteria", task.criteria),
        "## Evidence to return\nList affected files and tests actually run. Flag unknowns and any proposed change outside scope.",
    ]
        .filter(Boolean)
        .join("\n\n");
}
export function sameTask(a: Contract, b: Contract) {
    return (
        a.goal === b.goal &&
        a.allowed === b.allowed &&
        a.protectedPaths === b.protectedPaths &&
        a.criteria === b.criteria
    );
}
export function taskJSON(contract: Contract, pinned?: TaskVersion) {
    return JSON.stringify({ version: 1, contract, pinned }, null, 2);
}
export function parseTaskJSON(text: string): { contract: Contract; pinned?: TaskVersion } {
    const data = JSON.parse(text);
    if (
        data?.version !== 1 ||
        !validContract(data.contract) ||
        (data.pinned !== undefined && !validVersion(data.pinned))
    )
        throw Error("Choose a valid compiler/task.json file.");
    const clean = ({ goal, allowed, protectedPaths, criteria }: Contract) => ({
        goal,
        allowed,
        protectedPaths,
        criteria,
    });
    return {
        contract: clean(data.contract),
        pinned: data.pinned
            ? { id: data.pinned.id, date: data.pinned.date, contract: clean(data.pinned.contract) }
            : undefined,
    };
}

const paths = (s: string) =>
    lines(s).map((p) =>
        p
            .replaceAll("\\", "/")
            .replace(/^\.\//, "")
            .replace(/\/\*\*$/, "/"),
    );
const matches = (path: string, pattern: string) =>
    pattern.endsWith("/") ? path.startsWith(pattern) : path === pattern;
export function scope(task: Contract, pull: PullResult) {
    const allow = paths(task.allowed),
        block = paths(task.protectedPaths);
    const invalid = [...allow, ...block].some((p) => /^[A-Za-z]:|^\/|[*?[\]]|(^|\/)\.\.?(\/|$)|\/\//.test(p));
    const protectedHits = pull.paths.filter((p) => block.some((rule) => matches(p, rule)));
    const outside =
        allow.length && !invalid ? pull.paths.filter((p) => !allow.some((rule) => matches(p, rule))) : [];
    const status =
        protectedHits.length || outside.length
            ? "violated"
            : !pull.complete || invalid || (!block.length && !allow.length)
              ? "unknown"
              : "matched";
    return { status, protectedHits, outside, invalid };
}
export function reviewSummary(
    task: Contract,
    pull: PullResult,
    ratings: Evidence,
    pinned?: TaskVersion,
    repo?: string | null,
) {
    const { status, protectedHits, outside, invalid } = scope(task, pull);
    const criteria = lines(task.criteria).map((c, i) => {
        const item = ratings[i];
        return `[${item?.note.trim() ? item.status : "unknown"}] ${c}${item?.note.trim() ? " — " + item.note.trim() : ""}`;
    });
    const followUp = [
        ...protectedHits.map((path) => "Resolve the protected change in " + path + "."),
        ...outside
            .filter((p) => !protectedHits.includes(p))
            .map((path) => "Review out-of-scope file " + path + "."),
        ...(invalid ? ["Replace unsupported patterns with exact files or directories."] : []),
        ...(status === "unknown" ? ["Confirm the complete list of changed files and task scope."] : []),
        ...(pull.ci !== "passing" ? ["Check CI and attach a verified result."] : []),
        ...criteria.filter((c) => !c.startsWith("[pass]")).map((c) => "Verify " + c),
    ];
    return [
        `# Review PR #${pull.number} · ${pull.title}`,
        repo && "https://github.com/" + repo + "/pull/" + pull.number,
        pull.head && "Revision " + pull.head,
        pinned &&
            (sameTask(task, pinned.contract) ? "Pinned task " : "Modified draft based on ") +
                pinned.id +
                " · " +
                pinned.date,
        task.goal && "Task: " + task.goal,
        `Changed paths: ${status}. CI checks: ${pull.ci}.`,
        list("Protected paths touched", protectedHits.join("\n")),
        list("Out of scope", outside.join("\n")),
        list("Acceptance evidence", criteria.join("\n")),
        list("Review signals", pull.reasons.join("\n")),
        list(
            "Removed definitions to verify",
            (pull.removedDefinitions ?? [])
                .map(({ path, symbol, line }) => {
                    const link = diffUrl(repo ?? null, pull, path, line ? "-" + line : undefined);
                    return [symbol, path, line ? "old line " + line : "", link].filter(Boolean).join(" · ");
                })
                .join("\n"),
        ),
        followUp.length
            ? list("Follow-up", followUp.join("\n"))
            : "## Follow-up\nReview the diff and evidence before making a decision.",
        list("Allowed", task.allowed),
        list("Protected", task.protectedPaths),
    ]
        .filter(Boolean)
        .join("\n\n");
}

export const TARGETS = [
    { name: "Codex", path: "AGENTS.md" },
    { name: "Claude Code", path: "CLAUDE.md" },
    { name: "Cursor", path: ".cursor/rules/project.mdc" },
    { name: "GitHub Copilot", path: ".github/copilot-instructions.md" },
];
export function documents(w: Workspace, selected: string[]) {
    const body = [w.context.trim() && "# Project context\n\n" + w.context.trim(), contractText(w.contract)]
        .filter(Boolean)
        .join("\n\n");
    const docs: { path: string; content: string }[] = [];
    const selectedSkills = workspaceSkills(w).filter((s) => s.text.trim());
    for (const target of TARGETS.filter((t) => selected.includes(t.name))) {
        const native = target.name === "Claude Code" || target.name === "Codex";
        const skills = skillDocuments(selectedSkills, target.name);
        const header =
            target.name === "Cursor"
                ? "---\ndescription: Project scope and verification rules\nalwaysApply: true\n---\n\n"
                : "";
        const steps = skills.map((s) => (native ? "- Follow " + s.path : s.body)).join("\n\n");
        docs.push({
            path: target.path,
            content: header + body + (steps ? "\n\n## Skills\n" + steps : "") + "\n",
        });
        if (native) for (const { path, content } of skills) docs.push({ path, content });
    }
    docs.push({ path: "compiler/task.json", content: taskJSON(w.contract, w.pinned) });
    return docs;
}

type ScriptReference = { name: string; folder?: string; found: boolean | null };

function relativeFolder(path: string) {
    const value = path
        .trim()
        .replace(/^["']|["']$/g, "")
        .replaceAll("\\", "/");
    if (value.startsWith("/") || /[^\p{L}\p{N} ._/-]/u.test(value)) return null;
    const parts = value.split("/").filter((part) => part && part !== ".");
    return parts.includes("..") ? null : parts.join("/") || ".";
}

// Inspect common literal commands only. Never resolve variables, run shell code
// or infer the presence of another folder's scripts from this manifest.
export function scriptCheck(text: string, manifest: string, folder = ".") {
    const pkg = JSON.parse(manifest);
    if (
        !pkg ||
        typeof pkg !== "object" ||
        Array.isArray(pkg) ||
        typeof pkg.scripts !== "object" ||
        Array.isArray(pkg.scripts) ||
        !pkg.scripts
    )
        throw Error("Use a package.json with a scripts object.");
    const names = new Set(
        Object.keys(pkg.scripts).filter((k) => typeof pkg.scripts[k] === "string" && pkg.scripts[k].trim()),
    );
    const target = relativeFolder(folder);
    const results = new Map<string, ScriptReference>();
    const pattern =
        /\bcd\s+("[^"\n]+"|'[^'\n]+'|[^\s;&|`]+)|\b(?:npm|pnpm|yarn)\s+(?:(?:--prefix|--dir|--cwd|-C)(?:=|\s+)("[^"\n]+"|'[^'\n]+'|[^\s;&|`]+)\s+)?(?:run(?:-script)?\s+([\w:.-]+)|(test|start|dev|build|lint))\b/g;
    for (const line of text.split(/\r?\n/)) {
        let cwd: string | null | undefined;
        for (const [, cd, flag, script, shortcut] of line.matchAll(pattern)) {
            if (cd) {
                cwd = relativeFolder(cd);
                continue;
            }
            const name = script || shortcut;
            const dir = flag ? relativeFolder(flag) : undefined;
            const location =
                cwd === null || dir === null
                    ? null
                    : cwd && dir
                      ? relativeFolder(cwd + "/" + dir)
                      : (dir ?? cwd);
            const found =
                target == null || (location !== undefined && location !== target) ? null : names.has(name);
            const reference: ScriptReference = { name, found };
            if (location !== undefined) reference.folder = location ?? "Unknown folder";
            results.set(JSON.stringify([reference.folder, name]), reference);
        }
    }
    return [...results.values()];
}

export async function readReview<T>(
    route: "activity" | "github" | "queue",
    payload: unknown,
    signal?: AbortSignal,
): Promise<T> {
    const res = await fetch("/review/" + route, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal,
    });
    const raw = await res.json().catch(() => null);
    if (!res.ok || !raw)
        throw Error(
            typeof raw?.detail === "string"
                ? raw.detail
                : "Check the repository name, PR number or file format.",
        );
    return raw as T;
}
