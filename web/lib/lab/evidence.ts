import { contextSteps, report } from "./experiment";
import { profileFiles } from "./agents";
import type { RecordItem } from "./records";

type Effect = {
    delta: number;
    extraTokens: number;
    offered: number;
    activated: number;
    verified: number;
};
type Comparison = {
    agent: string;
    project: string;
    origin: string;
    source: "model" | "recorded";
    label: string;
    detail: string;
    effects: Map<string, Effect>;
};

export function normalizedRepo(repo: string) {
    return repo
        .trim()
        .toLowerCase()
        .replace(/^https:\/\/github\.com\//, "")
        .replace(/\/$/, "")
        .replace(/\.git$/, "");
}

/**
 * A prompt contributes once per target, project and comparison. For a repeated save,
 * use the latest fully scored experiment. Group skills by their exact instructions
 * so a revision never silently pools results from another version.
 */
export function evidenceAcrossTasks(records: RecordItem[]) {
    const groups = new Map<string, Comparison>();
    for (const record of [...records].sort((a, b) => Date.parse(b.date) - Date.parse(a.date))) {
        if (record.kind !== "run") continue;
        const { input, observations, origin } = record.payload;
        const task = input.prompt.trim();
        const project = input.project;
        const repo = normalizedRepo(origin?.repo ?? "");
        const sources = new Set(Object.values(observations).map((o) => o.source));
        const [source] = sources;
        if (sources.size !== 1 || (source !== "recorded" && source !== "model")) continue;
        for (const r of report(input, observations)) {
            if (!r.complete) continue;
            const base = r.rows.some((row) => row.id === "compiled") ? "compiled" : "raw";
            const add = (label: string, afterId: string, beforeId: string, detail = "") => {
                const after = r.rows.find((row) => row.id === afterId);
                const before = r.rows.find((row) => row.id === beforeId);
                if (after?.mean == null || before?.mean == null) return;
                if (detail)
                    label =
                        (after.withProfile ? "Agent file · " : input.nativeSkills ? "File · " : "Inline · ") +
                        label;
                // A skill named "All skills" or "X on context" must not hide another comparison.
                const group = after.withProfile
                    ? "agent"
                    : after.skillCount > 1
                      ? "set"
                      : after.skillCount
                        ? "skill"
                        : "text";
                const comparison = group + (before.id === "context" ? "-on-context" : "");
                const key = JSON.stringify([r.agent, project, repo, source, comparison, label, detail]);
                let row = groups.get(key);
                if (!row) {
                    row = {
                        agent: r.agent,
                        project,
                        origin: repo,
                        source,
                        label,
                        detail,
                        effects: new Map(),
                    };
                    groups.set(key, row);
                }
                if (row.effects.has(task)) return;
                const native =
                    after.withProfile || (!!input.nativeSkills && after.skillCount > before.skillCount);
                row.effects.set(task, {
                    delta: after.mean - before.mean,
                    extraTokens: after.estimate - before.estimate,
                    offered: native ? input.repeats : 0,
                    activated: native ? after.activated : 0,
                    verified: native ? after.verified : 0,
                });
            };
            add("Revision", "compiled", "raw");
            add("Context", "context", base);
            if (input.agentProfile) {
                const detail = profileFiles(input.agentProfile, r.agent)
                    .map((f) => f.path + "\n" + f.content)
                    .join("\n\n");
                add(input.agentProfile.name + " · profile", "agent", base, detail);
                add(input.agentProfile.name + " · profile on context", "agentContext", "context", detail);
            }
            for (const { id, percent } of contextSteps(input)) {
                add(percent + "% context", id, base);
                add("Full vs " + percent + "% context", "context", id);
            }
            const several = r.skillEffects.length > 1;
            r.skillEffects.forEach(({ skill }, i) => {
                add(skill.name, several ? "skill" + i : "skills", base, skill.text.trim());
                add(
                    skill.name + " on context",
                    several ? "paired" + i : "full",
                    "context",
                    skill.text.trim(),
                );
            });
            if (several) {
                const set = r.skillEffects.map((e) => e.skill.name + "\n" + e.skill.text.trim()).join("\n\n");
                add("All skills", "skills", base, set);
                add("All skills on context", "full", "context", set);
            }
        }
    }
    return [...groups.values()]
        .map(({ effects, ...rest }) => {
            const values = [...effects.values()];
            const deltas = values.map((e) => e.delta);
            const total = (field: keyof Effect) => values.reduce((n, e) => n + e[field], 0);
            const round = (n: number) => Math.round(n * 10) / 10;
            return {
                ...rest,
                count: values.length,
                mean: round(total("delta") / values.length),
                extraTokens: Math.round(total("extraTokens") / values.length),
                offered: total("offered"),
                activated: total("activated"),
                verified: total("verified"),
                helped: deltas.filter((n) => n > 0).length,
                hurt: deltas.filter((n) => n < 0).length,
                neutral: deltas.filter((n) => n === 0).length,
                min: round(Math.min(...deltas)),
                max: round(Math.max(...deltas)),
            };
        })
        .sort((a, b) => b.count - a.count || a.agent.localeCompare(b.agent) || b.mean - a.mean);
}
