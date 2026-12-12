import { blank, validate, type Experiment } from "./lab/experiment";

export type DraftKind = "agent" | "skill";
import { installationFiles, validProfile, type AgentProfile, type Host } from "./lab/agents";
export { HOSTS, type Host } from "./lab/agents";
type NativeFile = { path: string; content: string };
export type Probe = { query: string; activate: boolean; check?: string };
export type AuthoringReport = {
    name: string;
    description: string;
    language: "tr" | "en";
    profile: string;
    signals: string[];
    edit: boolean;
    model: string | null;
    usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    files: Partial<Record<Host, NativeFile[]>>;
    probes: Probe[];
    checks: string[];
    notes: string[];
    references: number;
};

export type Draft = {
    kind: DraftKind;
    content: string;
    team: boolean;
    task: string;
    project: string;
    report?: AuthoringReport;
    requested: boolean;
    present: boolean;
    warning: string | null;
};
export const PROFILES: Record<string, string> = {
    auto: "Detect from task",
    "code-review": "Code review",
    debug: "Debugging",
    tests: "Test design",
    documentation: "Documentation",
    "data-analysis": "Data analysis",
    research: "Research",
    implementation: "Implementation",
    task: "General task",
};
export const STARTERS = [
    {
        label: "Review a pull request",
        task: "Review the patch for behavior changes. For each regression, identify the affected path, a failing input and a focused test. Do not edit files.",
    },
    {
        label: "Verify setup instructions",
        task: "README için kurulum adımlarını kontrol et. Proje dosyalarına dayanarak eksik ön koşulları ve çalıştırılacak komutları sırayla listele.",
    },
    {
        label: "Analyze a CSV",
        task: "Analyze the CSV of weekly orders. Check duplicates and missing values, then report each region’s return rate with sample sizes.",
    },
];

// Manual observations are bounded to three per request and isolated by target.
export type Decisions = Partial<Record<Host, Record<number, boolean[]>>>;
export function activationSummary(cases: Probe[], rows: Record<number, boolean[]> = {}) {
    const pos = cases.flatMap((c, i) => (c.activate ? (rows[i] ?? []) : []));
    const neg = cases.flatMap((c, i) => (c.activate ? [] : (rows[i] ?? [])));
    return {
        hits: pos.filter(Boolean).length,
        positive: pos.length,
        falseAlarms: neg.filter(Boolean).length,
        negative: neg.length,
    };
}
export function nativeFiles(draft: Draft, host: Host): NativeFile[] {
    return installationFiles(draft.kind, host, draft.report?.files[host] ?? []);
}

/** Compare explicit prompt instructions or the same discoverable skill across hosts. */
export function experimentFor(
    draft: Draft,
    query?: string,
    shouldActivate = true,
    inline = false,
    check?: string,
): Experiment {
    const r = draft.report;
    if (!r) throw Error("Generate a new draft to include checks.");
    const prompt = query || draft.task;
    const acceptance = check?.trim()
        ? [check.trim()]
        : shouldActivate
          ? r.checks
          : [
                r.language === "tr"
                    ? "İlişkili görev kapsam dışındaki işlem uygulanmadan tamamlandı."
                    : "Complete the related request without applying the excluded procedure.",
            ];
    const checks = Array.from(new Set(acceptance.map((text) => text.replace(/\s+/g, " ").trim())));
    if (checks.some((c) => c.length > 250))
        throw Error("Shorten the acceptance check to 250 characters for Agent Lab.");
    const setup: Experiment = {
        ...blank(),
        project: draft.project,
        prompt,
        checks: checks.map((c) => "? " + c).join("\n"),
    };
    if (draft.kind === "skill") {
        const source = nativeFiles(draft, "codex")[0]?.content;
        if (!source) throw Error("No installable skill returned.");
        setup.nativeSkills = true;
        setup.skills = [{ name: r.name, text: source }];
    } else if (!inline) {
        const profile: AgentProfile = {
            name: r.name,
            files: {
                codex: nativeFiles(draft, "codex"),
                claude: nativeFiles(draft, "claude"),
                copilot: nativeFiles(draft, "copilot"),
            },
        };
        if (!validProfile(profile))
            throw Error("No installable agent profile. Check the draft or use the inline prompt comparison.");
        setup.agentProfile = profile;
    } else {
        setup.compiled = draft.content + "\n\n## Current assignment\n" + prompt;
    }
    const error = validate(setup);
    if (error) throw Error(error);
    return setup;
}
