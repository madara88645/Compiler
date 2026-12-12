/** Pure experiment planner and evaluator. No model or browser dependencies. */
import { skillFiles, type SkillFile } from "./skillFiles";
export type Skill = { name: string; text: string };
export type Experiment = {
    prompt: string;
    compiled: string;
    context: string;
    skills: Skill[];
    checks: string;
    agents: string[];
    repeats: number;
    sweep: boolean;
    excerpt?: 25 | 50 | 75;
    pairSkills?: boolean;
    nativeSkills?: boolean;
    // The task's file boundaries are held fixed, including in the baseline.
    boundaries?: string;
    project: string;
};
export type Condition = {
    id: string;
    label: string;
    prompt: string;
    instruction: string;
    context: string;
    selected: Skill[];
    contextChars: number;
    skillCount: number;
};
export type Observation = {
    output: string;
    source: "recorded" | "model" | "example";
    inputTokens?: number | null;
    outputTokens?: number | null;
    cost?: number | null;
    ms?: number | null;
    reviewMinutes?: number | null;
    // A manual decision is intentionally not inferred from output length or formatting.
    decisions?: Record<number, boolean>;
    skillUse?: "used" | "unused" | "partial" | "unknown";
    skillEvidence?: string;
};
export type Observations = Record<string, Observation>;
export type Trial = { id: string; agent: string; condition: Condition; repeat: number; files: SkillFile[] };
export const activation = (obs?: Observation) =>
    obs?.skillEvidence?.trim() ? (obs.skillUse ?? "unknown") : "unknown";
export const estimate = (condition: Condition, native?: boolean) =>
    tokens(condition.prompt) +
    (native ? skillFiles(condition.selected, "").reduce((n, f) => n + tokens(f.content), 0) : 0);

export const blank = (): Experiment => ({
    prompt: "",
    compiled: "",
    context: "",
    skills: [{ name: "Skill 1", text: "" }],
    checks: "",
    agents: ["Codex", "Claude Code"],
    repeats: 1,
    sweep: false,
    project: "",
});
export const lines = (value: string) =>
    value
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
export const checksFor = (text: string) =>
    lines(text).map((line) => ({
        kind: line.startsWith("?") ? "manual" : line.startsWith("!") ? "exclude" : "include",
        text: line.replace(/^[!?]\s*/, ""),
    }));
export function tokens(text: string) {
    // An explicit estimate for manual agents with unknown tokenizers, never billed usage.
    return Math.ceil(new TextEncoder().encode(text).length / 4);
}
export function conditions(input: Experiment): Condition[] {
    const result: Condition[] = [];
    const raw = input.prompt.trim();
    const base = input.compiled.trim() || raw;
    const context = input.context.trim();
    const skills = input.skills.filter((s) => s.text.trim());
    const add = (id: string, label: string, instruction: string, ctx = "", selected: Skill[] = []) => {
        const prompt = [
            instruction,
            input.boundaries?.trim(),
            ctx && "## Project context\n" + ctx,
            ...(input.nativeSkills
                ? []
                : selected.map((s) => "## Skill · " + s.name.trim() + "\n" + s.text.trim())),
        ]
            .filter(Boolean)
            .join("\n\n");
        result.push({
            id,
            label,
            prompt,
            instruction,
            context: ctx,
            selected,
            contextChars: ctx.length,
            skillCount: selected.length,
        });
    };
    add("raw", "Prompt only", raw);
    if (base !== raw) add("compiled", "Compiled", base);
    // Shorten context only at word boundaries. Do not mutate the skill's instructions.
    const fraction = input.excerpt ?? 50;
    const cut = Math.floor((context.length * fraction) / 100);
    const slice = context.slice(0, cut);
    const excerpt = input.sweep
        ? (/\s/.test(context[cut] ?? "") ? slice : slice.replace(/\S*$/, "")).trim()
        : "";
    const shortLabel = fraction + "% context";
    if (excerpt) add("excerpt", shortLabel, base, excerpt);
    if (context) add("context", "+ Context", base, context);
    if (skills.length > 1) {
        skills.forEach((s, i) => add("skill" + i, "+ " + s.name, base, "", [s]));
    }
    if (skills.length) add("skills", skills.length === 1 ? "+ Skill" : "+ All skills", base, "", skills);
    if (skills.length > 1 && input.pairSkills && context) {
        skills.forEach((s, i) => add("paired" + i, "Context + " + s.name, base, context, [s]));
    }
    if (skills.length && excerpt) add("excerptFull", shortLabel + " + skills", base, excerpt, skills);
    if (context && skills.length) add("full", "Context + skills", base, context, skills);
    return result;
}

export function trials(input: Experiment): Trial[] {
    const variants = conditions(input);
    const all: Trial[] = [];
    for (let i = 0; i < input.repeats; i++) {
        // Rotate the starting condition between repeats to reduce ordering effects.
        for (let index = 0; index < variants.length; index++) {
            const condition = variants[(index + i) % variants.length];
            input.agents.forEach((agent, k) =>
                all.push({
                    id: `a${k}.${condition.id}.${i + 1}`,
                    repeat: i + 1,
                    agent,
                    condition,
                    files: input.nativeSkills ? skillFiles(condition.selected, agent) : [],
                }),
            );
        }
    }
    return all;
}

export function validate(input: Experiment) {
    if (!input.prompt.trim()) return "Add the prompt you want to test.";
    if (input.excerpt != null && ![25, 50, 75].includes(input.excerpt))
        return "Choose a context excerpt of 25%, 50% or 75%.";
    if (
        !input.agents.length ||
        input.agents.length > 3 ||
        input.agents.some((a) => !a.trim() || a.length > 80) ||
        new Set(input.agents.map((a) => a.trim().toLowerCase())).size !== input.agents.length
    ) {
        return "Select one to three different agents or models.";
    }
    if (![1, 2, 3].includes(input.repeats)) return "Select one to three trials per condition.";
    const checks = checksFor(input.checks);
    if (!checks.length || checks.length > 12 || checks.some((c) => !c.text || c.text.length > 250)) {
        return "Add 1–12 checks, up to 250 characters each.";
    }
    const seen = new Set<string>();
    for (const check of checks) {
        const key = check.text.toLowerCase();
        if (seen.has(key)) return "Each check should be unique.";
        seen.add(key);
    }
    const skills = input.skills.filter((s) => s.text.trim());
    if (
        skills.length > 3 ||
        skills.some((s) => !s.name.trim() || s.name.length > 50 || /[\r\n]/.test(s.name)) ||
        new Set(skills.map((s) => s.name.trim().toLowerCase())).size !== skills.length
    ) {
        return "Give each skill a unique name.";
    }
    const variants = conditions(input);
    if (input.nativeSkills && !skills.length) return "Add a skill file or turn off native skill testing.";
    if (input.nativeSkills && new Set(skills.map((s) => skillFiles([s], "")[0].path)).size !== skills.length)
        return "Use a distinct SKILL.md name for each project skill so it stays the same in every trial.";
    if (input.sweep && input.context.trim() && !variants.some((v) => v.id === "excerpt"))
        return "The excerpt is too short for a whole word. Choose a larger excerpt or disable it.";
    if (variants.length < 2) return "Add context, a skill or a revised prompt to compare.";
    if (
        variants.some(
            (v) =>
                v.prompt.length +
                    (input.nativeSkills ? v.selected.reduce((n, s) => n + s.text.length, 0) : 0) >
                20_000,
        )
    )
        return "Keep each combined input under 20,001 characters.";
    return "";
}

export function assess(checks: string, observation?: Observation) {
    const output = observation?.output.trim().normalize("NFC").toLowerCase();
    return checksFor(checks).map((check, i) => {
        const match = output?.includes(check.text.normalize("NFC").toLowerCase());
        const pass = !output
            ? undefined
            : check.kind === "manual"
              ? observation?.decisions?.[i]
              : check.kind === "exclude"
                ? !match
                : !!match;
        return { ...check, pass };
    });
}
export function score(checks: string, obs?: Observation): number | null {
    const verdicts = assess(checks, obs);
    if (!verdicts.length || verdicts.some((v) => v.pass === undefined)) return null;
    return (verdicts.filter((v) => v.pass).length * 100) / verdicts.length;
}

export function report(input: Experiment, evidence: Observations, maxInput = Infinity) {
    const plan = trials(input);
    const variants = conditions(input);
    const skills = input.skills.filter((s) => s.text.trim());
    return input.agents.map((agent) => {
        const rows = variants.map((condition) => {
            const items = plan.filter((t) => t.agent === agent && t.condition.id === condition.id);
            const observations = items.map((t) => evidence[t.id]);
            const scores = observations.map((o) => score(input.checks, o)).filter((v) => v !== null);
            const done = scores.length;
            const complete = done === input.repeats;
            const mean = complete ? scores.reduce((n, s) => n + s, 0) / done : null;
            const sum = (key: "cost" | "ms" | "inputTokens" | "outputTokens" | "reviewMinutes") =>
                observations.every((o) => o?.[key] != null)
                    ? observations.reduce((n, o) => n + (o[key] ?? 0), 0)
                    : null;
            const activations = observations.map(activation);
            const passed = scores.filter((s) => s === 100).length;
            const totalCost = sum("cost");
            return {
                ...condition,
                mean,
                done,
                complete,
                scores,
                estimate: estimate(condition, input.nativeSkills),
                activated: activations.filter((a) => a === "used" || a === "partial").length,
                verified: activations.filter((a) => a !== "unknown").length,
                totalCost,
                elapsed: sum("ms"),
                inputTokens: sum("inputTokens"),
                outputTokens: sum("outputTokens"),
                passed,
                reviewMinutes: sum("reviewMinutes"),
                costPerPass: complete && passed > 0 && totalCost != null ? totalCost / passed : null,
            };
        });
        const find = (id: string) => rows.find((c) => c.id === id);
        const baseline = find("compiled") ?? rows[0];
        const delta = (id: string, from: string) => {
            const a = find(id)?.mean,
                b = find(from)?.mean;
            return a == null || b == null ? null : Math.round((a - b) * 10) / 10;
        };
        const complete = rows.every((r) => r.complete);
        const ranked = complete
            ? rows
                  .filter((row) => row.estimate <= maxInput)
                  .sort((a, b) => (b.mean ?? 0) - (a.mean ?? 0) || a.estimate - b.estimate)
            : [];
        const best = ranked[0]?.mean ? ranked[0] : null;
        return {
            agent,
            rows,
            best,
            complete,
            limited: rows.some((row) => row.estimate > maxInput),
            skillEffects: skills.map((skill, i) => ({
                skill,
                alone: delta(skills.length > 1 ? "skill" + i : "skills", baseline.id),
                withContext: delta(skills.length > 1 ? "paired" + i : "full", "context"),
            })),
            extraContext: delta("context", "excerpt"),
            extraContextWithSkills: delta("full", "excerptFull"),
            promptLift: delta("compiled", "raw"),
            contextLift: delta("context", baseline.id),
            skillLift: delta("skills", baseline.id),
            skillWithContext: delta("full", "context"),
            contextWithSkills: delta("full", "skills"),
            combinedLift: delta("full", baseline.id),
            gain: best ? delta(best.id, "raw") : null,
        };
    });
}

export const signed = (n: number | null) => (n == null ? "—" : (n > 0 ? "+" : "") + n + " pp");

export function conclusions(input: Experiment, evidence: Observations) {
    return report(input, evidence).map((r) => {
        if (!r.complete)
            return (
                r.agent +
                " · Finish " +
                r.rows.reduce((n, row) => n + input.repeats - row.done, 0) +
                " more trials or manual checks to compare."
            );
        if (!r.best)
            return r.agent + " · No check passed. Review the task and checks before adding more context.";
        const best = r.best;
        return `${r.agent} · ${best.label} met ${Number(best.mean?.toFixed(1))}% of checks (${signed(r.gain)} vs prompt only). ${best.contextChars} context characters, ${best.skillCount} skill${best.skillCount === 1 ? "" : "s"}, ~${best.estimate} input tokens.`;
    });
}

// Import only in response to the exact exported plan. A changed task or agent order
// must not silently pair old replies with a new baseline.
export function exportPlan(input: Experiment, data: Observations = {}) {
    return {
        version: 1,
        delivery: input.nativeSkills ? "files" : "inline",
        checks: lines(input.checks),
        trials: trials(input).map((t) => ({
            id: t.id,
            agent: t.agent,
            repeat: t.repeat,
            setup: t.condition.label,
            prompt: t.condition.prompt,
            output: data[t.id]?.output ?? "",
            ...(input.nativeSkills
                ? {
                      files: t.files,
                      skillUse: data[t.id]?.skillUse ?? "unknown",
                      skillEvidence: data[t.id]?.skillEvidence ?? "",
                  }
                : {}),
            inputTokens: data[t.id]?.inputTokens ?? null,
            outputTokens: data[t.id]?.outputTokens ?? null,
            ms: data[t.id]?.ms ?? null,
            cost: data[t.id]?.cost ?? null,
            reviewMinutes: data[t.id]?.reviewMinutes ?? null,
        })),
    };
}
export function importReplies(input: Experiment, json: string) {
    const payload = JSON.parse(json);
    if (
        payload?.version !== 1 ||
        !Array.isArray(payload.trials) ||
        JSON.stringify(payload.checks) !== JSON.stringify(lines(input.checks))
    )
        throw Error("Use a JSON plan with these same checks.");
    if ((payload.delivery ?? "inline") !== (input.nativeSkills ? "files" : "inline"))
        throw Error("Use the same skill delivery mode as the current plan.");
    const expected = new Map(trials(input).map((t) => [t.id, t]));
    const result: Observations = {};
    for (const row of payload.trials) {
        const t = expected.get(row?.id);
        if (
            !t ||
            t.agent !== row.agent ||
            t.condition.prompt !== row.prompt ||
            row.repeat !== t.repeat ||
            typeof row.output !== "string" ||
            row.output.length > 24_000
        )
            throw Error("Mismatched or duplicate trial. Download the current plan.");
        expected.delete(t.id);
        if (
            !Array.isArray(row.files ?? []) ||
            (row.files ?? []).length !== t.files.length ||
            t.files.some((f, i) => row.files[i]?.path !== f.path || row.files[i]?.content !== f.content)
        )
            throw Error("Skill files differ from this trial.");
        if (!row.output.trim()) continue;
        const obs: Observation = { output: row.output, source: "recorded" };
        if (t.files.length) {
            if (
                !["used", "unused", "partial", "unknown"].includes(row.skillUse ?? "unknown") ||
                typeof (row.skillEvidence ?? "") !== "string" ||
                (row.skillEvidence ?? "").length > 600
            )
                throw Error("Invalid skill activation evidence.");
            obs.skillUse = row.skillUse ?? "unknown";
            obs.skillEvidence = row.skillEvidence ?? "";
        }
        for (const key of ["inputTokens", "outputTokens", "ms", "cost", "reviewMinutes"] as const) {
            const n = row[key];
            if (n == null) continue;
            if (
                !Number.isFinite(n) ||
                n < 0 ||
                n > 1e9 ||
                (key !== "cost" && key !== "reviewMinutes" && !Number.isInteger(n))
            )
                throw Error("Invalid usage value.");
            obs[key] = n;
        }
        result[t.id] = obs;
    }
    if (!Object.keys(result).length) throw Error("The file contains no recorded responses.");
    return result;
}

// A partially filled kit can be imported more than once. Keep decisions and
// measured values for identical replies only. Never carry costs to new output.
export function mergeReplies(current:Observations,incoming:Observations){
    const result={...current};
    for(const [id,next] of Object.entries(incoming)){
        const prior=current[id];
        if(prior?.output!==next.output){
            result[id]=next;
            continue;
        }
        const merged={...prior,...next};
        if(!next.skillEvidence?.trim()&&prior.skillEvidence?.trim()){
            merged.skillEvidence=prior.skillEvidence;
            merged.skillUse=prior.skillUse;
        }
        result[id]=merged;
    }
    return result;
}
