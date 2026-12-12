import { readFileSync } from "node:fs";
import { beforeEach, describe, it, expect } from "vitest";
import { conditions, trials, type Experiment, type Observations } from "./experiment";
import { compilerTask, example, sampleReplies } from "./example";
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
    toWorkspace,
    type RecordItem,
} from "./records";
import {
    documents,
    diffUrl,
    reviewSummary,
    scope,
    scriptCheck,
    taskJSON,
    parseTaskJSON,
    sameTask,
    type PullResult,
} from "./contracts";
import { evidenceAcrossTasks } from "./evidence";

const workspace = {
    ...emptyWorkspace(),
    repo: "u/r",
    project: "foo",
    notes: "Private note",
    skill: "Run npm run build",
    context: "Test the project",
    contract: {
        goal: "Document setup",
        allowed: "README.md\n./app/**",
        protectedPaths: "app/users/",
        criteria: "Test suite passes\nNo change to routes",
    },
};
const pull: PullResult = {
    number: 3,
    title: "Docs",
    draft: false,
    head: null,
    paths: ["README.md", "app/index.ts"],
    ci: "unknown",
    complete: true,
    verdict: "review",
    tests: [],
    action: "Review changes",
    reasons: [],
    related: [],
};

describe("review evidence", () => {
    it("links changed and removed lines only for GitHub data with a file hash", () => {
        const hash = "a".repeat(64);
        const changed = {
            ...pull,
            diffIds: { "app/index.ts": hash },
            removedDefinitions: [{ path: "app/index.ts", symbol: "oldFn", line: 12 }],
        };
        const expected = "https://github.com/user/repo/pull/3/files#diff-" + hash;
        expect(diffUrl("user/repo", changed, "app/index.ts", "+2")).toBe(expected + "R2");
        expect(diffUrl(null, changed, "app/index.ts", "+2")).toBeNull();
        expect(diffUrl("user/repo", changed, "missing")).toBeNull();
        expect(reviewSummary(workspace.contract, changed, {}, undefined, "user/repo")).toContain(
            expected + "L12",
        );
    });
    it("keeps the original task distinct from edits in a versioned handoff", () => {
        const original = { id: "task123", date: new Date().toISOString(), contract: workspace.contract };
        const draft = { ...workspace.contract, allowed: "app/" };
        const value = parseTaskJSON(taskJSON(draft, original));
        expect(value.pinned).toEqual(original);
        expect(sameTask(value.contract, original.contract)).toBe(false);
        expect(reviewSummary(value.contract, pull, {}, original)).toContain(
            "Modified draft based on task123",
        );
        expect(reviewSummary(original.contract, pull, {}, original)).toContain("Pinned task task123");
        expect(() => parseTaskJSON('{"version":1,"contract":{}}')).toThrow();
        expect(() => parseTaskJSON('{"version":4}')).toThrow();
        expect(scope({ ...draft, protectedPaths: "**/*.ts" }, pull).status).toBe("unknown");
    });
    it("requires a complete inventory, gives protected paths priority and respects path segments", () => {
        expect(scope(workspace.contract, pull).status).toBe("matched");
        expect(scope(workspace.contract, { ...pull, complete: false }).status).toBe("unknown");
        expect(scope(emptyWorkspace().contract, pull).status).toBe("unknown");
        expect(
            scope(workspace.contract, {
                ...pull,
                paths: ["app/users/x", "app/users2/a", "app2/x", "README.mdx"],
            }),
        ).toEqual({
            status: "violated",
            protectedHits: ["app/users/x"],
            outside: ["app2/x", "README.mdx"],
            invalid: false,
        });
    });
    it("does not count an unevidenced decision as verified", () => {
        const text = reviewSummary(workspace.contract, pull, {
            0: { status: "pass", note: "   " },
            1: { status: "fail", note: "See api/route.py" },
        });
        expect(text).toContain("[unknown] Test suite passes");
        expect(text).toContain("[fail] No change to routes");
        expect(text).toContain("See api/route.py");
        expect(text).not.toContain("Private note");
    });
    it("validates manifest references without executing them", () => {
        expect(
            scriptCheck(
                "npm test; yarn run build; pnpm run test; npm run lint:quick",
                '{"scripts":{"test":"vitest","lint:quick":"eslint"}}',
            ),
        ).toEqual([
            { name: "test", found: true },
            { name: "build", found: false },
            { name: "lint:quick", found: true },
        ]);
        expect(() => scriptCheck("npm test", "{}")).toThrow();
    });
    it("only checks explicitly scoped scripts in a matching directory", () => {
        const manifest = '{"scripts":{"test":"vitest","empty":" "}}';
        const commands = [
            "cd ./web && npm test",
            "npm --prefix=web run test",
            "cd apps && pnpm -C client run test",
            "yarn --cwd 'web' run lint",
            "npm --prefix $ROOT run test",
            "cd ../web && npm test",
            "npm run empty",
        ].join("\n");
        expect(scriptCheck(commands, manifest, "./web/")).toEqual([
            { folder: "web", name: "test", found: true },
            { folder: "apps/client", name: "test", found: null },
            { folder: "web", name: "lint", found: false },
            { folder: "Unknown folder", name: "test", found: null },
            { name: "empty", found: false },
        ]);
        expect(scriptCheck("npm --prefix web run test", manifest)).toEqual([
            { folder: "web", name: "test", found: null },
        ]);
    });
});

describe("handoffs and project packs", () => {
    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
    });
    it("restores both starter languages as distinct, unscored experiments", () => {
        for (const lang of ["en", "tr"] as const) {
            const suffix = lang === "tr" ? "-tr" : "";
            const json = readFileSync(
                `${import.meta.dirname}/../../../docs/evaluations/compiler-starter${suffix}.json`,
                "utf8",
            );
            expect(restoreRecords(json)).toBe(3);
            expect(restoreRecords(json)).toBe(0);
            const starters: RecordItem[] = JSON.parse(json).records;
            const inputs = starters.map((record) => {
                if (record.kind !== "run") throw Error("Expected a saved experiment");
                expect(record.payload.observations).toEqual({});
                expect(record.payload.live).toBe(false);
                return record.payload.input;
            });
            expect(inputs[0]).toEqual(compilerTask(lang));
            expect(inputs.map((input) => trials(input).length)).toEqual([8, 20, 6]);
        }
        expect(readRecords()).toHaveLength(6);
    });

    it("keeps the task boundaries and project local, out of the URL", () => {
        const input = fromWorkspace(workspace);
        expect(input.checks).toBe("? Test suite passes\n? No change to routes");
        expect(
            conditions(input).every(
                (c) => c.prompt.includes("app/users/") && !c.prompt.includes("Private note"),
            ),
        ).toBe(true);
        const url = handOff({ to: "lab", input, origin: workspace });
        expect(url).toBe("/lab?resume=1");
        history.replaceState(null, "", url);
        expect(takeBridge("lab")).toEqual({ to: "lab", input, origin: workspace });
        expect(takeBridge("lab")).toBeNull();
        history.replaceState(null, "", "/");
    });
    it("takes only the winning inputs and preserves previous notes and paths", () => {
        const input = {
            ...fromWorkspace(workspace),
            compiled: "New goal",
            skills: [
                { name: "One", text: "A" },
                { name: "Two", text: "B" },
            ],
        };
        const condition = conditions(input).find((c) => c.id === "skill1")!;
        const result = toWorkspace(
            { input, observations: {}, origin: workspace },
            { agent: "Codex", condition },
        );
        expect(result).toMatchObject({
            context: "",
            skill: "B",
            project: "foo",
            repo: "u/r",
            contract: { ...workspace.contract, goal: "New goal" },
        });
        expect(result.notes).toContain(workspace.notes);
        expect(fromWorkspace(result).skills).toEqual([input.skills[1]]);
        const all = toWorkspace({ input, observations: {}, origin: workspace });
        expect(fromWorkspace(all).skills).toEqual(input.skills);
        expect(fromWorkspace({ ...all, skill: "Edited" }).skills).toEqual([
            { name: "Project skill", text: "Edited" },
        ]);
    });
    it("exports skill files once per tool and leaves out private notes", () => {
        const files = documents(
            { ...workspace, skill: "---\nname: hello\ndescription: Check project commands.\n---\nRun tests" },
            ["Claude Code", "Codex", "Cursor", "GitHub Copilot"],
        );
        expect(files).toHaveLength(7);
        const get = (name: string) => files.find((f) => f.path === name)?.content;
        expect(get("AGENTS.md")).toContain(".agents/skills/hello/SKILL.md");
        expect(get("AGENTS.md")).not.toContain("Run tests");
        expect(get(".claude/skills/hello/SKILL.md")).toContain("Check project commands.");
        expect(get(".claude/skills/hello/SKILL.md")?.match(/name: hello/g)).toHaveLength(1);
        expect(get(".cursor/rules/project.mdc")).toContain("alwaysApply: true");
        expect(get(".github/copilot-instructions.md")).toContain("Run tests");
        expect(files.every((f) => !f.content.includes(workspace.notes))).toBe(true);
        expect(JSON.parse(get("compiler/task.json")!).contract).toEqual(workspace.contract);
    });
    it("saves and removes records without accepting sample observations", () => {
        const entry: RecordItem = {
            ...identity(),
            project: "foo",
            title: "test",
            kind: "workspace",
            payload: workspace,
        };
        saveRecord(entry);
        expect(readRecords()).toEqual([entry]);
        deleteRecord(entry.id);
        expect(readRecords()).toEqual([]);
        expect(() =>
            saveRecord({
                ...identity(),
                project: "",
                title: "demo",
                kind: "run",
                payload: { input: example(), observations: sampleReplies() },
            }),
        ).toThrow();
    });
});

function record(prompt: string, day: number, positive = true, extra: Partial<Experiment> = {}): RecordItem {
    const input = { ...example(), agents: ["Agent"], checks: "pass", prompt, ...extra };
    const observations: Observations = {};
    for (const t of trials(input))
        observations[t.id] = {
            output: (t.condition.id === "context") === positive ? "pass" : "miss",
            source: "recorded",
        };
    return {
        id: String(day),
        date: new Date(Date.UTC(2026, 0, day)).toISOString(),
        title: prompt,
        project: input.project,
        kind: "run",
        payload: { input, observations },
    };
}
describe("cross-task evidence", () => {
    it("restores complete runs and notes once, retaining manual decisions and earlier history", () => {
        localStorage.clear();
        const entry = record("manual task", 4, true, { checks: "? Correct output" });
        if (entry.kind === "run")
            Object.assign(entry.payload.observations["a0.raw.1"], { decisions: { 0: false }, cost: 0.37 });
        const prior = record("another", 3);
        saveRecord(prior);
        const copy = backupJSON([entry]);
        expect(restoreRecords(copy)).toBe(1);
        expect(restoreRecords(copy)).toBe(0);
        expect(readRecords()).toEqual([entry, prior]);
        expect(() => restoreRecords(backupJSON([record("new", 9), record("conflict", 4)]))).toThrow(
            /different content/,
        );
        expect(() => restoreRecords(copy.replace('"0":false', '"99":false'))).toThrow(/valid Compiler/);
        expect(readRecords()).toEqual([entry, prior]);
        localStorage.clear();
    });
    it("counts the newest complete result per task once, excluding unfinished snapshots", () => {
        const unfinished = record("one", 5);
        if (unfinished.kind === "run") delete unfinished.payload.observations["a0.raw.1"];
        const rows = evidenceAcrossTasks([
            record("one", 1),
            record("one", 2, false),
            record("two", 3),
            unfinished,
        ]);
        expect(rows.find((r) => r.label === "Context")).toMatchObject({
            mean: 0,
            count: 2,
            helped: 1,
            hurt: 1,
            neutral: 0,
        });
    });
    it("only counts evidenced file use, shows marginal tokens and keeps excerpt sizes distinct", () => {
        const entries = [
            record("first", 1, true, { repeats: 2, sweep: true, nativeSkills: true }),
            record("second", 2, false, { sweep: true, excerpt: 25, nativeSkills: true }),
        ];
        for (const entry of entries) {
            if (entry.kind === "run") {
                entry.payload.origin = {
                    ...workspace,
                    repo: entry.id === "1" ? "Foo/Code" : "https://github.com/foo/code.git",
                };
                Object.assign(entry.payload.observations["a0.skills.1"], {
                    skillUse: entry.id === "1" ? "used" : "unused",
                    skillEvidence: "log line 24",
                });
                Object.assign(entry.payload.observations["a0.full.1"], {
                    skillUse: "used",
                    skillEvidence: " ",
                });
            }
        }
        const rows = evidenceAcrossTasks(entries);
        const skill = rows.find((r) => r.label === "File · Release notes");
        expect(skill).toMatchObject({ origin: "foo/code", count: 2, offered: 3, verified: 2, activated: 1 });
        expect(skill?.extraTokens).toBeGreaterThan(0);
        expect(rows.find((r) => r.label === "File · Release notes on context")).toMatchObject({
            offered: 3,
            activated: 0,
            verified: 0,
        });
        expect(rows.find((r) => r.label === "Full vs 50% context")).toMatchObject({ count: 1, mean: 100 });
        expect(rows.find((r) => r.label === "Full vs 25% context")).toMatchObject({ count: 1, mean: -100 });
        expect(rows.find((r) => r.label === "Context")?.extraTokens).toBeGreaterThan(
            rows.find((r) => r.label === "25% context")!.extraTokens,
        );
    });
    it("keeps projects, agent versions, skill revisions and model responses separate", () => {
        const skill = (text: string) => [{ name: "Fix", text }];
        const model = record("three", 3, true, { skills: skill("one") });
        if (model.kind === "run")
            for (const o of Object.values(model.payload.observations)) o.source = "model";
        const rows = evidenceAcrossTasks([
            record("first", 1, true, { skills: skill("one") }),
            record("next", 2, true, { skills: skill("two") }),
            model,
            record("x", 4, true, { project: "p", skills: skill("one") }),
            record("y", 5, true, { agents: ["other"], skills: skill("one") }),
        ]);
        expect(rows.filter((r) => r.label === "Inline · Fix")).toHaveLength(5);
    });
});
