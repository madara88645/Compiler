import { activationReport, caseError, restoreActivation } from "./activation";
import { describe, expect, it } from "vitest";
import { type Draft, activationSummary, experimentFor, nativeFiles } from "./authoring";
import { exportPlan, importReplies, report, trials, validate } from "./lab/experiment";
import { trialKit } from "./lab/kit";
import { evidenceAcrossTasks } from "./lab/evidence";
import { inputBreakdown } from "../app/lab/InputBreakdown";

const draft = (): Draft => ({
    kind: "agent",
    task: "Review the change.",
    team: false,
    requested: false,
    present: false,
    warning: null,
    project: "project",
    content: "Review a patch.",
    report: {
        name: "test-profile",
        description: "only reviews",
        language: "en",
        profile: "code-review",
        signals: [],
        edit: false,
        model: null,
        probes: [],
        checks: ["Include evidence."],
        notes: [],
        references: 0,
        files: {
            codex: [{ path: ".codex/agents/test-profile.toml", content: 'name = "test-profile"' }],
            claude: [{ path: ".claude/agents/test-profile.md", content: "Review only." }],
            copilot: [{ path: ".github/agents/test-profile.agent.md", content: "Review only." }],
        },
    },
});

describe("native authoring handoff", () => {
    it("holds the request fixed for native agent trials and isolates traces from scores", () => {
        const input = {
            ...experimentFor(draft()),
            context: "Use source snippets.",
            agents: ["Codex", "Claude Code", "Copilot"],
        };
        const plan = exportPlan(input);
        expect(plan.delivery).toBe("agents");
        expect(plan.trials).toHaveLength(12);
        for (const target of input.agents) {
            const rows = plan.trials.filter((t) => t.agent === target);
            expect(rows[0].prompt).toBe(rows[2].prompt);
            expect(rows[1].prompt).toBe(rows[3].prompt);
            expect(rows[0].files).toEqual([]);
            expect(rows[2].files).toHaveLength(1);
            expect(rows[2].files).toEqual(rows[3].files);
        }
        const files = trialKit(input, {});
        expect(
            files.find((f) => f.path === "a2.agent.1/overlay/.github/agents/test-profile.agent.md")?.content,
        ).toBe("Review only.");
        for (const t of plan.trials) {
            t.output = "Answer";
            t.skillUse = "used";
            t.skillEvidence = t.id.includes(".agent.") ? "trace id" : "";
        }
        const observations = importReplies(input, JSON.stringify(plan));
        for (const [id, row] of Object.entries(observations)) row.decisions = { 0: id.includes(".agent.") };
        const result = report(input, observations)[0];
        expect(result.agentEffect).toMatchObject({ delta: 100, wins: 1 });
        expect(result.best).toMatchObject({ withProfile: true, activated: 1, verified: 1 });
        expect(result.rows.find((r) => r.id === "agentContext")).toMatchObject({ activated: 0, verified: 0 });
        expect(inputBreakdown(result.rows).find((r) => r.id === "agent")?.parts[3]).toBeGreaterThan(0);
        const history = evidenceAcrossTasks([
            {
                kind: "run",
                id: "x",
                project: "project",
                title: "one",
                date: "2026-12-12",
                payload: { input, observations },
            },
        ]);
        expect(history.find((r) => r.agent === "Codex" && r.label.includes("Agent file"))).toMatchObject({
            activated: 1,
            verified: 1,
        });
        plan.trials.find((t) => t.files?.length)!.files![0].content = "modified";
        expect(() => importReplies(input, JSON.stringify(plan))).toThrow(/Agent files/);
    });
    it("allows inline tests as a separate experiment", () => {
        const input = experimentFor(draft(), "Related request", false, true);
        expect(input.checks).toContain("excluded procedure");
        expect(input.compiled).toContain("Review a patch.");
        expect(input.agentProfile).toBeUndefined();
        expect(trials(input).every((t) => !t.files.length)).toBe(true);
    });
    it("validates paths before building ZIP entries and rejects unsupported hosts", () => {
        const d = draft();
        const input = experimentFor(d);
        expect(validate({ ...input, agents: ["Cursor"] })).toMatch(/Codex/);
        d.report!.files.codex![0].path = ".codex/agents/../../private.toml";
        expect(() => nativeFiles(d, "codex")).toThrow();
        expect(validate(input)).toMatch(/Invalid agent/);
        expect(trialKit(input, {}).every((f) => !f.path.includes(".."))).toBe(true);
        expect(() => experimentFor(d)).toThrow();
    });
    it("keeps a quoted frontmatter name and the exact installed skill", () => {
        const d = draft();
        d.kind = "skill";
        const content = '---\nname: "test-profile"\ndescription: "Run on change"\n---\n\nUse it.\n';
        d.report!.files.codex = [{ path: ".agents/skills/test-profile/SKILL.md", content }];
        const s = experimentFor(d);
        const run = trials({ ...s, agents: ["GitHub Copilot"] })[1];
        expect(run.files).toEqual([{ path: ".github/skills/test-profile/SKILL.md", content }]);
    });
    it("keeps positive recall and false activation denominators separate", () => {
        expect(
            activationSummary(
                [
                    { query: "yes", activate: true },
                    { query: "no", activate: false },
                ],
                { 0: [true, false, true], 1: [false] },
            ),
        ).toEqual({ positive: 3, hits: 2, negative: 1, falseAlarms: 0 });
    });
});

describe("activation cases", () => {
    it("can restore host observations only against the exact same exported files", () => {
        const d = draft();
        const probes = [
            { query: "Update this code.", activate: false, check: "Preserves surrounding text." },
        ];
        const state = {
            probes,
            decisions: { claude: { 0: [true, false] }, codex: {}, copilot: { 0: [false] } },
        };
        const file = activationReport(d, "codex", state);
        expect(restoreActivation(d, JSON.stringify(file))).toEqual(state);
        expect(experimentFor(d, probes[0].query, false, false, probes[0].check).checks).toEqual(
            "? Preserves surrounding text.",
        );
        const changed = draft();
        changed.report!.files.claude![0].content += "extra";
        expect(() => restoreActivation(changed, JSON.stringify(file))).toThrow(/differ/);
        for (const bad of [
            { 0: [true, 1] },
            { 9: [] },
            { 0: [true, false, true, true] },
            { wrong: { booleans: true } },
        ]) {
            const data = JSON.parse(JSON.stringify(file));
            data.targets.claude.observations = bad;
            expect(() => restoreActivation(d, JSON.stringify(data))).toThrow(/report/);
        }
    });
    it("does not count normalized duplicates as a new test", () => {
        const probes = [{ query: "Update the file", activate: false }];
        expect(caseError(probes, { query: " update   THE file ", activate: true })).toMatch(/already/);
        expect(caseError(probes, { query: " ", activate: true })).toMatch(/Enter/);
        expect(caseError(probes, { query: "Check", activate: true })).toBe("");
    });
});
