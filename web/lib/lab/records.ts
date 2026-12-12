import {
    blank,
    validate,
    trials,
    conclusions,
    checksFor,
    lines,
    type Condition,
    type Experiment,
    type Observations,
    type Skill,
} from "./experiment";
import { validProfile } from "./agents";

export type Contract = {
    goal: string;
    allowed: string;
    protectedPaths: string;
    criteria: string;
};
export type TaskVersion = { id: string; date: string; contract: Contract };
export type Workspace = {
    project: string;
    repo: string;
    context: string;
    skill: string;
    notes: string;
    skillSet?: Skill[];
    pinned?: TaskVersion;
    contract: Contract;
};
export const emptyWorkspace = (): Workspace => ({
    project: "",
    repo: "",
    context: "",
    skill: "",
    notes: "",
    contract: { goal: "", allowed: "", protectedPaths: "", criteria: "" },
});
export type Session = { input: Experiment; observations: Observations; origin?: Workspace; live?: boolean };
export type RecordItem = { id: string; date: string; title: string; project: string } & (
    { kind: "run"; payload: Session } | { kind: "workspace"; payload: Workspace }
);
const KEY = "promptc_records_v1";
const SESSION = "promptc_bridge_v1";
const LIMIT = 50;
const isText = (v: unknown): v is string => typeof v === "string" && v.length <= 50_000;
export function validContract(task: Contract) {
    return !!task && [task.goal, task.allowed, task.protectedPaths, task.criteria].every(isText);
}
export function validVersion(pin: TaskVersion) {
    return (
        !!pin &&
        isText(pin.id) &&
        /^[\w-]{1,80}$/.test(pin.id) &&
        isText(pin.date) &&
        Number.isFinite(Date.parse(pin.date)) &&
        validContract(pin.contract)
    );
}
function validWorkspace(w: Workspace) {
    return (
        !!w &&
        [w.project, w.repo, w.context, w.skill, w.notes].every(isText) &&
        validContract(w.contract) &&
        (w.pinned === undefined || validVersion(w.pinned)) &&
        (w.skillSet === undefined ||
            (Array.isArray(w.skillSet) &&
                w.skillSet.length <= 3 &&
                w.skillSet.every((s) => s && isText(s.text) && isText(s.name))))
    );
}
function validSetup(input: Experiment) {
    return (
        !!input &&
        [
            input.prompt,
            input.compiled,
            input.context,
            input.project,
            input.checks,
            input.boundaries ?? "",
        ].every(isText) &&
        Array.isArray(input.skills) &&
        input.skills.length > 0 &&
        input.skills.length <= 3 &&
        input.skills.every((s) => s && isText(s.text) && isText(s.name)) &&
        Array.isArray(input.agents) &&
        input.agents.length <= 3 &&
        input.agents.every(isText) &&
        [1, 2, 3].includes(input.repeats) &&
        typeof input.sweep === "boolean" &&
        (input.pairSkills === undefined || typeof input.pairSkills === "boolean") &&
        (input.nativeSkills === undefined || typeof input.nativeSkills === "boolean") &&
        (input.agentProfile === undefined || validProfile(input.agentProfile)) &&
        [25, 50, 75, "all"].includes(input.excerpt ?? 50)
    );
}
function validRecord(r: RecordItem): boolean {
    if (
        !r ||
        !isText(r.id) ||
        !r.id.trim() ||
        r.id.length > 100 ||
        !isText(r.title) ||
        !isText(r.project) ||
        !isText(r.date) ||
        !Number.isFinite(Date.parse(r.date))
    )
        return false;
    if (r.kind === "workspace") return validWorkspace(r.payload) && r.payload.project === r.project;
    if (r.kind !== "run" || !r.payload) return false;
    const { input, observations } = r.payload;
    if (
        !validSetup(input) ||
        validate(input) ||
        input.project !== r.project ||
        !observations ||
        typeof observations !== "object" ||
        Array.isArray(observations) ||
        (r.payload.origin !== undefined && !validWorkspace(r.payload.origin)) ||
        (r.payload.live !== undefined && typeof r.payload.live !== "boolean") ||
        (r.payload.live && (input.nativeSkills || input.agentProfile))
    )
        return false;
    const ids = new Set(trials(input).map((t) => t.id));
    const checks = checksFor(input.checks);
    return Object.entries(observations).every(
        ([id, o]) =>
            ids.has(id) &&
            !!o &&
            isText(o.output) &&
            o.output.length <= 24_000 &&
            (o.source === "recorded" || o.source === "model") &&
            (r.payload.live === undefined || (o.source === "model") === r.payload.live) &&
            isText(o.skillEvidence ?? "") &&
            ["used", "unused", "partial", "unknown"].includes(o.skillUse ?? "unknown") &&
            [o.cost, o.ms, o.inputTokens, o.outputTokens, o.reviewMinutes].every(
                (v) => v == null || (Number.isFinite(v) && v >= 0),
            ) &&
            (o.decisions === undefined ||
                (o.decisions &&
                    typeof o.decisions === "object" &&
                    !Array.isArray(o.decisions) &&
                    Object.entries(o.decisions).every(
                        ([k, v]) =>
                            typeof v === "boolean" && /^\d+$/.test(k) && checks[Number(k)]?.kind === "manual",
                    ))),
    );
}

export function readRecords(): RecordItem[] {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return [];
    const entries: RecordItem[] = JSON.parse(raw);
    if (!Array.isArray(entries) || !entries.every(validRecord)) throw Error("Invalid saved sessions");
    return entries;
}
export function saveRecord(entry: RecordItem) {
    if (!validRecord(entry)) throw Error("Invalid session");
    const items = readRecords();
    if (items.length >= LIMIT) throw Error("Remove a saved session before adding another.");
    localStorage.setItem(KEY, JSON.stringify([entry, ...items]));
}
export function backupJSON(records: RecordItem[]) {
    if (!records.length || records.length > LIMIT || !records.every(validRecord))
        throw Error("No valid snapshots to export.");
    return JSON.stringify({ schema: "compiler.snapshots", version: 1, records });
}
export function restoreRecords(json: string) {
    let backup;
    try {
        backup = JSON.parse(json);
    } catch {
        throw Error("The backup is not valid JSON.");
    }
    const entries: RecordItem[] = backup?.records;
    if (
        backup?.schema !== "compiler.snapshots" ||
        backup.version !== 1 ||
        !Array.isArray(entries) ||
        !entries.length ||
        entries.length > LIMIT ||
        !entries.every(validRecord)
    )
        throw Error("Choose a valid Compiler snapshot backup.");
    const existing = readRecords();
    const byId = new Map(existing.map((item) => [item.id, item]));
    for (const entry of entries) {
        const previous = byId.get(entry.id);
        if (previous && JSON.stringify(previous) !== JSON.stringify(entry))
            throw Error("A snapshot with the same ID has different content. Nothing was changed.");
        byId.set(entry.id, entry);
    }
    if (byId.size > LIMIT) throw Error("This backup exceeds the 50-snapshot limit. No changes made.");
    const added = byId.size - existing.length;
    // A single setItem keeps the existing history intact if storage is full.
    if (added)
        localStorage.setItem(
            KEY,
            JSON.stringify([...byId.values()].sort((a, b) => Date.parse(b.date) - Date.parse(a.date))),
        );
    return added;
}
export function deleteRecord(id: string) {
    localStorage.setItem(KEY, JSON.stringify(readRecords().filter((r) => r.id !== id)));
}
export function identity() {
    return { id: crypto.randomUUID(), date: new Date().toISOString() };
}

// Hand-offs use a single-use, tab-local token. Prompts and personal notes never enter URLs.
export type Bridge =
    | { to: "lab"; input: Experiment; observations?: Observations; origin?: Workspace; live?: boolean }
    | { to: "review" | "workspace"; workspace: Workspace };
export function handOff(value: Bridge) {
    sessionStorage.setItem(SESSION, JSON.stringify(value));
    return "/" + value.to + "?resume=1";
}
export function takeBridge(to: Bridge["to"]): Bridge | null {
    if (!new URLSearchParams(location.search).has("resume")) return null;
    const raw = sessionStorage.getItem(SESSION);
    if (!raw) return null;
    sessionStorage.removeItem(SESSION);
    const value: Bridge = JSON.parse(raw);
    if (value?.to !== to) return null;
    if (value.to === "lab") {
        const i = value.input;
        if (
            !validSetup(i) ||
            (i.agentProfile && value.live) ||
            (value.origin !== undefined && !validWorkspace(value.origin))
        )
            return null;
        if (
            value.observations &&
            !validRecord({
                ...identity(),
                title: "",
                project: i.project,
                kind: "run",
                payload: { input: i, observations: value.observations },
            })
        )
            return null;
    } else if (
        !validRecord({ ...identity(), title: "", project: "", kind: "workspace", payload: value.workspace })
    )
        return null;
    return value;
}
function combineSkills(skills: Skill[]) {
    return skills.length === 1 ? skills[0].text : skills.map((s) => `## ${s.name}\n${s.text}`).join("\n\n");
}
export function workspaceSkills(w: Workspace) {
    return w.skillSet?.length && combineSkills(w.skillSet) === w.skill
        ? w.skillSet
        : [{ name: "Project skill", text: w.skill }];
}
export function fromWorkspace(w: Workspace): Experiment {
    return {
        ...blank(),
        project: w.project,
        prompt: w.contract.goal,
        context: w.context,
        skills: workspaceSkills(w),
        boundaries: [
            w.contract.allowed.trim() && "Paths in scope:\n" + w.contract.allowed.trim(),
            w.contract.protectedPaths.trim() && "Protected paths:\n" + w.contract.protectedPaths.trim(),
        ]
            .filter(Boolean)
            .join("\n\n"),
        checks: lines(w.contract.criteria)
            .map((s) => "? " + s)
            .join("\n"),
    };
}

export function toWorkspace(
    { input, observations, origin }: Session,
    choice?: { agent: string; condition: Condition },
): Workspace {
    const prior = origin?.project === input.project ? origin : emptyWorkspace();
    const selected = choice?.condition.selected ?? input.skills.filter((s) => s.text.trim());
    const skill = combineSkills(selected);
    const summary = choice
        ? `Selected for ${choice.agent} · ${choice.condition.label} (` +
          choice.condition.contextChars +
          " context characters, " +
          selected.length +
          " skills)."
        : Object.keys(observations).length
          ? conclusions(input, observations).join("\n")
          : "";
    return {
        ...prior,
        project: input.project,
        context: choice?.condition.context ?? input.context,
        skill,
        skillSet: selected,
        contract: {
            ...prior.contract,
            goal: choice?.condition.instruction ?? input.prompt,
            criteria: checksFor(input.checks)
                .map((c) =>
                    c.kind === "manual" ? c.text : (c.kind === "exclude" ? "Exclude " : "Include ") + c.text,
                )
                .join("\n"),
        },
        notes: [prior.notes, summary].filter(Boolean).join("\n\n"),
    };
}
