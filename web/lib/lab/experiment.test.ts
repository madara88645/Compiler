import { describe, it, expect } from "vitest";
import {
    assess,
    blank,
    conditions,
    exportPlan,
    importReplies,
    mergeReplies,
    report,
    score,
    tokens,
    trials,
    validate,
    type Experiment,
    type Observations,
} from "./experiment";
import { compilerTask, example, practiceTask, sampleReplies } from "./example";
import { trialKit } from "./kit";
import { skillFiles } from "./skillFiles";

const task = (): Experiment => ({ ...example(), agents: ["Codex", "Claude Code"] });

it("keeps ratings and trace on unchanged incremental imports only", () => {
    const prior = {
        source: "recorded" as const,
        output: "old",
        decisions: { 0: true },
        skillUse: "used" as const,
        skillEvidence: "log 44",
        cost: 0.9,
    };
    const incoming = { source: "recorded" as const, output: "new" };
    const saved = mergeReplies(
        { a: prior, b: prior, c: prior },
        {
            a: { ...incoming, output: "old", skillUse: "unknown", skillEvidence: "", ms: 400 },
            b: incoming,
        },
    );
    expect(saved.a).toEqual({ ...prior, ms: 400 });
    expect(saved.b).toEqual(incoming);
    expect(saved.c).toEqual(prior);
});
const replies = (input: Experiment, output = "ok"): Observations =>
    Object.fromEntries(trials(input).map((t) => [t.id, { source: "recorded", output }]));

describe("experiment design", () => {
    it("keeps the baseline clean and checks out of the shared text", () => {
        const input = {
            ...task(),
            compiled: "New task",
            boundaries: "Never edit src/",
            checks: "?Pass tests",
        };
        const items = conditions(input);
        expect(items.map((v) => v.id)).toEqual(["raw", "compiled", "context", "skills", "full"]);
        expect(items[0].prompt).toBe(input.prompt + "\n\nNever edit src/");
        expect(items[2].prompt).toContain("New task");
        expect(items[2].prompt).not.toContain(input.skills[0].text);
        expect(items[3].prompt).not.toContain(input.context);
        expect(
            items.every((v) => !v.prompt.includes("Pass tests") && v.prompt.includes("Never edit src/")),
        ).toBe(true);
        expect(conditions({ ...input, compiled: input.prompt })).toHaveLength(4);
    });
    it("uses whole-word excerpts and pairwise tests", () => {
        const input = {
            ...task(),
            sweep: true,
            excerpt: 25 as const,
            context: "one two three four five six seven",
            pairSkills: true,
            skills: [
                { name: "A", text: "first" },
                { name: "B", text: "second" },
            ],
        };
        const variants = conditions(input);
        expect(variants.find((v) => v.id === "excerpt")?.context).toBe("one two");
        expect(variants.find((v) => v.id === "paired1")?.prompt).toContain("second");
        expect(variants.find((v) => v.id === "paired1")?.prompt).not.toContain("first");
        expect(variants.at(-1)?.selected).toHaveLength(2);
        expect(validate({ ...input, context: "singleword" })).toMatch(/whole word/);
        expect(tokens("a😀")).toBe(2);
    });
    it("rotates order without dropping any trial", () => {
        const items = trials({ ...task(), repeats: 3 });
        expect(items).toHaveLength(24);
        expect(new Set(items.map((t) => t.id)).size).toBe(24);
        expect(items[8].condition.id).toBe("context");
        expect(items[16].condition.id).toBe("skills");
    });
    it("rejects incomplete setups and ambiguous checks", () => {
        expect(validate(blank())).toMatch(/prompt/);
        expect(validate(task())).toBe("");
        expect(validate({ ...task(), agents: ["Codex", " codex "] })).toMatch(/different/);
        expect(validate({ ...task(), repeats: 4 })).toMatch(/trials/);
        expect(validate({ ...task(), checks: "GET\n!get" })).toMatch(/unique/);
        expect(validate({ ...task(), checks: "?" })).toMatch(/checks/);
        expect(validate({ ...task(), skills: [], context: "" })).toMatch(/context/);
        expect(validate({ ...task(), context: "a".repeat(20_000) })).toMatch(/20,001/);
    });
});

describe("scoring", () => {
    it("distinguishes a failed check, an unknown and a real zero", () => {
        const checks = "café\n!cloud\n?Tests pass";
        const o = { source: "recorded" as const, output: "CAFE\u0301" };
        expect(assess(checks, o).map((c) => c.pass)).toEqual([true, true, undefined]);
        expect(score(checks, o)).toBeNull();
        expect(score(checks, { ...o, decisions: { 2: true } })).toBe(100);
        expect(score(checks, { ...o, output: "cloud", decisions: { 2: false } })).toBe(0);
        expect(score("!secret", { ...o, output: "  " })).toBeNull();
    });
    it.each(["en", "tr"] as const)("keeps the %s example scores and shorter tie", (language) => {
        const [a, b] = report(example(language), sampleReplies(language));
        expect(a.rows.map((row) => row.mean)).toEqual([25, 75, 50, 100]);
        expect(b.rows.map((row) => row.mean)).toEqual([50, 100, 25, 100]);
        expect(a.contextLift).toBe(50);
        expect(a.skillLift).toBe(25);
        expect(a.skillWithContext).toBe(25);
        expect(a.best?.id).toBe("full");
        expect(b.skillLift).toBe(-25);
        expect(b.best?.id).toBe("context");
        expect(b.best?.totalCost).toBeNull();
        expect(b.contextWithSkills).toBe(75);
        expect(report(example(language), sampleReplies(language), a.rows[0].estimate)[0].best?.id).toBe(
            "raw",
        );
        expect(report(example(language), sampleReplies(language), 1)[0].best).toBeNull();
    });
    it("requires every repeat before making a recommendation", () => {
        const input = { ...task(), checks: "ok", repeats: 2 };
        const data = replies(input);
        data["a0.raw.1"].inputTokens = 10;
        data["a0.raw.2"].inputTokens = 13;
        data["a0.raw.2"].output = "failed";
        data["a0.raw.2"].cost = 0;
        delete data["a0.full.2"];
        const [a, b] = report(input, data);
        expect(a.best).toBeNull();
        expect(a.rows.at(-1)?.mean).toBeNull();
        expect(a.rows[0]).toMatchObject({ mean: 50, passed: 1, done: 2, inputTokens: 23, totalCost: null });
        expect(b.best?.id).toBe("raw");
        expect(report(input, replies(input, "missing"))[0].best).toBeNull();
    });
    it("measures isolated skill effects with and without context", () => {
        const input = {
            ...task(),
            checks: "ok",
            compiled: "Revision",
            pairSkills: true,
            sweep: true,
            skills: [
                { name: "Test", text: "test" },
                { name: "Build", text: "build" },
            ],
        };
        const data = replies(input, "failed");
        for (const id of ["raw", "skill0", "context", "paired0", "excerptFull"])
            data["a0." + id + ".1"].output = "ok";
        const [a] = report(input, data);
        expect(a.promptLift).toBe(-100);
        expect(a.skillEffects.map((s) => [s.alone, s.withContext])).toEqual([
            [100, 0],
            [0, -100],
        ]);
        expect(a.extraContextWithSkills).toBe(-100);
        expect(a.extraContext).toBe(100);
    });
    it("includes failed-trial spending in the cost per fully passing result", () => {
        const input = { ...task(), checks: "ok", repeats: 2 };
        const data = replies(input);
        Object.assign(data["a0.raw.1"], { cost: 1, reviewMinutes: 3.5 });
        Object.assign(data["a0.raw.2"], { cost: 2, reviewMinutes: 1.5, output: "miss" });
        expect(report(input, data)[0].rows[0]).toMatchObject({ costPerPass: 3, reviewMinutes: 5, passed: 1 });
        data["a0.raw.1"].output = "miss";
        expect(report(input, data)[0].rows[0].costPerPass).toBeNull();
    });
});

describe("portable trials", () => {
    it.each(["mobile-menu", "meeting-notes"])("isolates optional inputs in %s", (slug) => {
        const input = practiceTask(slug)!;
        expect(validate(input)).toBe("");
        const rows = exportPlan(input).trials;
        expect(rows.map((row) => row.id)).toEqual(["a0.raw.1", "a0.context.1", "a0.skills.1", "a0.full.1"]);
        expect(rows[0].prompt).toBe(input.prompt);
        rows.forEach(({ output, prompt }, i) => {
            expect(output).toBeFalsy();
            expect(prompt.includes(input.context)).toBe(i === 1 || i === 3);
            expect(prompt.includes(input.skills[0].text)).toBe(i >= 2);
            expect(prompt).not.toContain(input.checks);
        });
        expect(report(input, {})[0].best).toBeNull();
    });
    it("starts the repository task with clean controls and no implied scores", () => {
        const input = compilerTask();
        expect(validate(input)).toBe("");
        const rows = exportPlan(input).trials;
        expect(rows).toHaveLength(8);
        expect(input.prompt).toContain("in English");
        expect(compilerTask("tr").prompt).toContain("Türkçe");
        expect(rows.every((row) => !row.output && !row.prompt.includes("The trace shows"))).toBe(true);
        expect(report(input, {}).every((row) => row.best === null)).toBe(true);
        expect(rows[0].prompt).toBe(rows[4].prompt);
        expect(rows[4].files?.[0].path).toBe(".agents/skills/compiler-onboarding/SKILL.md");
        expect(rows[5].files?.[0].path).toBe(".claude/skills/compiler-onboarding/SKILL.md");
        input.skills.push({ ...input.skills[0], name: "Another label" });
        expect(validate(input)).toContain("distinct SKILL.md name");
    });
    it("compares native discovery without naming or including skills in the prompt", () => {
        const input = { ...task(), nativeSkills: true };
        const items = trials(input);
        expect(items[0].condition.prompt).toBe(items[4].condition.prompt);
        expect(items[0].files).toHaveLength(0);
        expect(items[4].files[0].path).toMatch(/^\.agents\/skills\//);
        expect(items[5].files[0].path).toMatch(/^\.claude\/skills\//);
        expect(items[4].files[0].content).toContain(input.skills[0].text);
        const files = trialKit(input, {});
        expect(files.filter((f) => f.path.endsWith("/input.md"))).toHaveLength(items.length);
        expect(files.find((f) => f.path === "a0.skills.1/input.md")?.content).toBe(input.prompt);
        expect(files.some((f) => f.path.startsWith("a0.raw.1/overlay"))).toBe(false);
        expect(files.some((f) => f.path.startsWith("a0.skills.1/overlay/.agents/"))).toBe(true);
    });
    it("does not let pasted skill names choose paths", () => {
        const files = skillFiles(
            [
                { name: "../../a", text: "do A" },
                { name: "a", text: "do B" },
                { name: "a", text: "do C" },
            ],
            "Codex",
        );
        expect(files.every((f) => /^\.agents\/skills\/[a-z0-9-]+\/SKILL\.md$/.test(f.path))).toBe(true);
        expect(new Set(files.map((f) => f.path)).size).toBe(3);
    });
    it("counts activation only with trace evidence and rejects changed overlays", () => {
        const input = { ...task(), nativeSkills: true };
        const data = replies(input);
        data["a0.skills.1"].skillUse = "used";
        expect(report(input, data)[0].rows[2]).toMatchObject({ verified: 0, activated: 0 });
        data["a0.skills.1"].skillEvidence = "session-local event 13";
        const plan = exportPlan(input, data);
        const observations = importReplies(input, JSON.stringify(plan));
        expect(report(input, observations)[0].rows[2]).toMatchObject({ verified: 1, activated: 1 });
        expect(() => importReplies({ ...input, nativeSkills: false }, JSON.stringify(plan))).toThrow(
            /delivery/,
        );
        plan.trials[4].files![0].content = "changed";
        expect(() => importReplies(input, JSON.stringify(plan))).toThrow(/files differ/);
    });
    it("imports a partial plan and measured zeros", () => {
        const input = task();
        const plan = exportPlan(input);
        Object.assign(plan.trials[1], { cost: 0, inputTokens: 3, output: "real reply" });
        expect(importReplies(input, JSON.stringify(plan))).toEqual({
            "a1.raw.1": { source: "recorded", output: "real reply", inputTokens: 3, cost: 0 },
        });
    });
    it("rejects changed checks, input, agents, IDs and invalid usage", () => {
        const input = task();
        const original = exportPlan(input, replies(input));
        const json = JSON.stringify(original);
        expect(() => importReplies({ ...input, checks: "different" }, json)).toThrow();
        expect(() => importReplies({ ...input, prompt: "New" }, json)).toThrow();
        expect(() => importReplies({ ...input, agents: ["Other"] }, json)).toThrow();
        for (const value of [
            { id: "__proto__" },
            { cost: -1 },
            { inputTokens: 1.2 },
            { output: 1 },
            { repeat: 2 },
        ]) {
            const row = { ...original.trials[0], ...value };
            expect(() => importReplies(input, JSON.stringify({ ...original, trials: [row] }))).toThrow();
        }
        expect(() =>
            importReplies(
                input,
                JSON.stringify({ ...original, trials: [original.trials[0], original.trials[0]] }),
            ),
        ).toThrow();
    });
});

describe("context amount and paired comparisons", () => {
    it("compares successive excerpts at fixed skill settings and pairs each repeat", () => {
        const input: Experiment = {
            ...task(),
            context: "abc def ghi jkl ",
            checks: "alpha\nbeta",
            compiled: "fixed",
            sweep: true,
            excerpt: "all",
            repeats: 3,
            agents: ["Codex"],
        };
        expect(validate(input)).toBe("");
        const plan = trials(input);
        expect(plan).toHaveLength(33);
        const data = replies(input);
        for (const t of plan) {
            const length = t.condition.contextChars;
            const good = t.condition.id === "excerpt50Full" && t.repeat !== 2;
            const baseline = t.condition.id === "raw" && t.repeat === 2;
            data[t.id] = {
                source: "recorded",
                output: good ? "alpha beta" : baseline ? "beta" : "other",
                inputTokens: 100 + length,
            };
        }
        const r = report(input, data)[0];
        expect(r.best?.id).toBe("excerpt50Full");
        expect(r.bestEffect).toMatchObject({ wins: 2, losses: 1, ties: 0, measuredTokens: 7, delta: 50 });
        expect(r.contextCurve.map((c) => c.chars)).toEqual([0, 3, 7, 11, 15]);
        expect(r.contextCurve[2].addSkills).toMatchObject({ delta: 66.7, wins: 2, losses: 0, ties: 1 });
        expect(r.contextCurve[2].addContext).toMatchObject({ delta: 0, measuredTokens: 4, ties: 3 });
        expect(r.contextCurve[3].addContextToSkills).toMatchObject({ delta: -66.7, losses: 2 });
        delete data["a0.excerpt50Full.2"];
        const partial = report(input, data)[0];
        expect(partial.best).toBeNull();
        expect(partial.contextCurve[2].addSkills).toMatchObject({
            delta: null,
            measuredTokens: null,
            wins: 0,
        });
    });
    it("skips blank or duplicate excerpts and keeps existing single-prefix IDs intact", () => {
        const input: Experiment = { ...task(), context: "two enormouswords", excerpt: "all", sweep: true };
        const rows = conditions(input);
        expect(rows.map((c) => c.id)).toContain("excerpt25");
        expect(rows.map((c) => c.id)).not.toContain("excerpt50");
        expect(new Set(rows.map((c) => c.prompt)).size).toBe(rows.length);
        expect(conditions({ ...input, excerpt: 50 }).map((c) => c.id)).toContain("excerpt");
        expect(validate({ ...input, context: "single" })).toMatch(/whole word/);
    });
    it("supports the largest offline plan, including file overlays and repeated trials", () => {
        const input: Experiment = {
            ...task(),
            compiled: "revised",
            context: "abc def ghi jkl",
            excerpt: "all",
            sweep: true,
            agents: ["Codex", "Claude Code", "Copilot"],
            skills: ["one", "two", "three"].map((name) => ({ name, text: "Use " + name })),
            nativeSkills: true,
            pairSkills: true,
            repeats: 3,
        };
        const plan = exportPlan(input, replies(input));
        expect(plan.trials).toHaveLength(153);
        expect(importReplies(input, JSON.stringify(plan))["a2.excerpt75Full.3"].output).toBe("ok");
        expect(() => importReplies({ ...input, excerpt: 25 }, JSON.stringify(plan))).toThrow();
    });
});
