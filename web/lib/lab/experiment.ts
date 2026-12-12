/** Pure experiment planner and evaluator. No model or browser dependencies. */
import { translator } from "../i18n/messages";
import { conditionLabel } from "./labels";
import { skillFiles, type SkillFile } from "./skillFiles";
import { hostOf, profileFiles, validProfile, type AgentProfile } from "./agents";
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
    excerpt?: 25 | 50 | 75 | "all";
    pairSkills?: boolean;
    nativeSkills?: boolean;
    agentProfile?: AgentProfile;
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
    withProfile?: boolean;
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

/** Each prefix ends on a word boundary. A small context can yield the same
 * prefix at two cutoffs. Do not bill a second trial for an identical prefix. */
export function contextSteps(input: Experiment) {
    const text = input.context.trim();
    const sizes = input.excerpt === "all" ? [25, 50, 75] : [input.excerpt ?? 50];
    const seen = new Set(["", text]);
    const steps: { id: string; percent: number; context: string }[] = [];
    if (!input.sweep || !text) return steps;
    for (const percent of sizes) {
        const cut = Math.floor((text.length * percent) / 100);
        const slice = text.slice(0, cut);
        const context = (/\s/.test(text[cut] ?? "") ? slice : slice.replace(/\S*$/, "")).trim();
        if (seen.has(context)) continue;
        seen.add(context);
        const id = input.excerpt === "all" ? "excerpt" + percent : "excerpt";
        steps.push({ id, percent, context });
    }
    return steps;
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
    const steps = contextSteps(input);
    for (const s of steps) add(s.id, s.percent + "% context", base, s.context);
    if (context) add("context", "+ Context", base, context);
    if (skills.length > 1) {
        skills.forEach((s, i) => add("skill" + i, "+ " + s.name, base, "", [s]));
    }
    if (skills.length) add("skills", skills.length === 1 ? "+ Skill" : "+ All skills", base, "", skills);
    if (skills.length > 1 && input.pairSkills && context) {
        skills.forEach((s, i) => add("paired" + i, "Context + " + s.name, base, context, [s]));
    }
    if (skills.length)
        for (const s of steps) add(s.id + "Full", s.percent + "% context + skills", base, s.context, skills);
    if (context && skills.length) add("full", "Context + skills", base, context, skills);
    if (input.agentProfile) {
        add("agent", "+ Agent profile", base);
        result[result.length - 1].withProfile = true;
        if (context) {
            add("agentContext", "Context + profile", base, context);
            result[result.length - 1].withProfile = true;
        }
    }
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
                    files:
                        condition.withProfile && input.agentProfile
                            ? profileFiles(input.agentProfile, agent)
                            : input.nativeSkills
                              ? skillFiles(condition.selected, agent)
                              : [],
                }),
            );
        }
    }
    return all;
}

export function validate(input: Experiment) {
    if (!input.prompt.trim()) return "Add the prompt you want to test.";
    if (input.excerpt != null && ![25, 50, 75, "all"].includes(input.excerpt))
        return "Choose a context excerpt of 25%, 50% or 75%.";
    if (
        !input.agents.length ||
        input.agents.length > 3 ||
        input.agents.some((a) => !a.trim() || a.length > (a.includes("::") ? 120 : 80)) ||
        new Set(input.agents.map((a) => a.trim().toLowerCase())).size !== input.agents.length
    ) {
        return "Select one to three different agents or models.";
    }
    if (![1, 2, 3].includes(input.repeats)) return "Select one to three trials per condition.";
    if (input.agentProfile) {
        if (!validProfile(input.agentProfile)) return "Invalid agent profile. Generate the profile again.";
        if (input.agents.some((agent) => !hostOf(agent)))
            return "Choose Codex, Claude Code or Copilot to test native agent files.";
    }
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
        skills.some((s) => !s.name.trim() || s.name.length > 64 || /[\r\n]/.test(s.name)) ||
        new Set(skills.map((s) => s.name.trim().toLowerCase())).size !== skills.length
    ) {
        return "Give each skill a unique name.";
    }
    const variants = conditions(input);
    if (input.nativeSkills && !skills.length) return "Add a skill file or turn off native skill testing.";
    if (input.nativeSkills && new Set(skills.map((s) => skillFiles([s], "")[0].path)).size !== skills.length)
        return "Use a distinct SKILL.md name for each project skill so it stays the same in every trial.";
    if (input.sweep && input.context.trim() && !contextSteps(input).length)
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
                estimate:
                    estimate(condition, input.nativeSkills) +
                    (condition.withProfile ? items[0].files.reduce((n, f) => n + tokens(f.content), 0) : 0),
                activated: activations.filter((a) => a === "used" || a === "partial").length,
                partial: activations.filter((a) => a === "partial").length,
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
        // Pair by repeat within this task. These are observations, not a
        // significance test or a claim about a population of tasks.
        function effect(id: string, from: string) {
            const before = find(from),
                after = find(id);
            if (!after || !before) return null;
            const paired =
                after.complete && before.complete ? after.scores.map((s, i) => s - before.scores[i]) : [];
            const measured =
                after.inputTokens != null && before.inputTokens != null
                    ? (after.inputTokens - before.inputTokens) / input.repeats
                    : null;
            return {
                delta: delta(id, from),
                estimatedTokens: after.estimate - before.estimate,
                measuredTokens: measured == null ? null : Math.round(measured * 10) / 10,
                wins: paired.filter((n) => n > 0).length,
                losses: paired.filter((n) => n < 0).length,
                ties: paired.filter((n) => n === 0).length,
            };
        }
        const levels = [
            { id: baseline.id, percent: 0 },
            ...contextSteps(input),
            { id: "context", percent: 100 },
        ];
        const contextCurve = input.context.trim()
            ? levels.map(({ id, percent }, i) => {
                  const withFiles = (idx: number) =>
                      idx === 0 ? "skills" : idx === levels.length - 1 ? "full" : levels[idx].id + "Full";
                  const row = find(id)!;
                  const other = find(withFiles(i));
                  return {
                      id,
                      percent,
                      chars: row.contextChars,
                      plain: row.mean,
                      withSkills: other?.mean ?? null,
                      addContext: i ? effect(id, levels[i - 1].id) : null,
                      addContextToSkills: i ? effect(withFiles(i), withFiles(i - 1)) : null,
                      addSkills: effect(withFiles(i), id),
                  };
              })
            : [];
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
            contextCurve,
            bestEffect: best && best.id !== "raw" ? effect(best.id, "raw") : null,
            agentEffect: effect("agent", baseline.id),
            agentWithContext: effect("agentContext", "context"),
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

const english = translator();

export const signed = (n: number | null, msg = english) =>
    n == null ? "—" : msg("{gain} pp", { gain: (n > 0 ? "+" : "") + n });

export function conclusions(input: Experiment, evidence: Observations, msg = english) {
    return report(input, evidence).map((r) => {
        if (!r.complete)
            return msg("{agent} · Finish {count} more trials or manual checks to compare.", {
                agent: r.agent,
                count: r.rows.reduce((n, row) => n + input.repeats - row.done, 0),
            });
        if (!r.best)
            return msg("{agent} · No check passed. Review the task and checks before adding more context.", {
                agent: r.agent,
            });
        const best = r.best;
        return msg(
            "{agent} · {setup} met {score}% of checks ({gain} vs prompt only). {profile}{length} context characters, {skills}, ~{tokens} input tokens.",
            {
                agent: r.agent,
                setup: conditionLabel(msg, best.label),
                score: Number(best.mean?.toFixed(1)),
                gain: signed(r.gain, msg),
                profile: best.withProfile
                    ? msg("Profile {name}, ", { name: input.agentProfile?.name ?? "" })
                    : "",
                length: best.contextChars,
                skills: msg(best.skillCount === 1 ? "{count} skill" : "{count} skills", {
                    count: best.skillCount,
                }),
                tokens: best.estimate,
            },
        );
    });
}

// Import only in response to the exact exported plan. A changed task or agent order
// must not silently pair old replies with a new baseline.
export function exportPlan(input: Experiment, data: Observations = {}) {
    return {
        version: 1,
        delivery: delivery(input),
        checks: lines(input.checks),
        trials: trials(input).map((t) => ({
            id: t.id,
            agent: t.agent,
            repeat: t.repeat,
            setup: t.condition.label,
            prompt: t.condition.prompt,
            output: data[t.id]?.output ?? "",
            ...(input.nativeSkills || input.agentProfile
                ? {
                      files: t.files.map(({ path, content }) => ({ path, content })),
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
function delivery(input: Experiment) {
    if (input.agentProfile) return input.nativeSkills ? "agents-and-skills" : "agents";
    return input.nativeSkills ? "files" : "inline";
}
export function importReplies(input: Experiment, json: string) {
    const payload = JSON.parse(json);
    if (
        payload?.version !== 1 ||
        !Array.isArray(payload.trials) ||
        JSON.stringify(payload.checks) !== JSON.stringify(lines(input.checks))
    )
        throw Error("Use a JSON plan with these same checks.");
    if ((payload.delivery ?? "inline") !== delivery(input))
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
            throw Error(
                t.condition.withProfile
                    ? "Agent files differ from this trial."
                    : "Skill files differ from this trial.",
            );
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
export function mergeReplies(current: Observations, incoming: Observations) {
    const result = { ...current };
    for (const [id, next] of Object.entries(incoming)) {
        const prior = current[id];
        if (prior?.output !== next.output) {
            result[id] = next;
            continue;
        }
        const merged = { ...prior, ...next };
        if (!next.skillEvidence?.trim() && prior.skillEvidence?.trim()) {
            merged.skillEvidence = prior.skillEvidence;
            merged.skillUse = prior.skillUse;
        }
        result[id] = merged;
    }
    return result;
}
