import {
    HOSTS,
    activationSummary,
    nativeFiles,
    type Draft,
    type Decisions,
    type Host,
    type Probe,
} from "./authoring";

export type ActivationSet = { probes: Probe[]; decisions: Decisions };
export const MAX_CASES = 20;
export const hosts = Object.keys(HOSTS) as Host[];

export function caseError(probes: Probe[], next: Probe) {
    const normalize = (text: string) => text.trim().normalize("NFC").replace(/\s+/g, " ").toLowerCase();
    if (!next.query.trim() || next.query.length > 800) return "Enter a test request of up to 800 characters.";
    if (probes.length >= MAX_CASES) return "Use up to 20 cases in one set.";
    if (probes.some((p) => normalize(p.query) === normalize(next.query)))
        return "This request is already in the set.";
    return "";
}

export function activationReport(draft: Draft, host: Host, state: ActivationSet) {
    const targets = Object.fromEntries(
        hosts.map((h) => [
            h,
            {
                files: nativeFiles(draft, h),
                observations: state.decisions[h] ?? {},
                metrics: activationSummary(state.probes, state.decisions[h]),
            },
        ]),
    );
    return {
        version: 2,
        host,
        name: draft.report?.name,
        kind: draft.kind,
        description: draft.report?.description,
        ...targets[host],
        probes: state.probes,
        targets,
    };
}

export function restoreActivation(draft: Draft, raw: string): ActivationSet {
    const data = JSON.parse(raw);
    const invalid = () => new Error("Choose this draft’s unmodified activation report.");
    if (
        !draft.report ||
        data?.version !== 2 ||
        data.name !== draft.report.name ||
        data.kind !== draft.kind ||
        data.description !== draft.report.description ||
        !Array.isArray(data.probes) ||
        data.probes.length < draft.report.probes.length ||
        data.probes.length > MAX_CASES
    )
        throw invalid();
    const probes: Probe[] = [],
        decisions: Decisions = {};
    for (const row of data.probes) {
        if (
            typeof row?.query !== "string" ||
            typeof row.activate !== "boolean" ||
            !row.query.trim() ||
            row.query.length > 800 ||
            (row.check != null &&
                (typeof row.check !== "string" || row.check.length > 250 || /[\r\n]/.test(row.check)))
        )
            throw invalid();
        const original = draft.report.probes[probes.length];
        if (
            original
                ? row.query !== original.query || row.activate !== original.activate || row.check != null
                : caseError(probes, row)
        )
            throw invalid();
        probes.push({ query: row.query, activate: row.activate, ...(row.check ? { check: row.check } : {}) });
    }
    for (const host of hosts) {
        const target = data.targets?.[host];
        const expected = nativeFiles(draft, host);
        if (
            !expected.length ||
            !Array.isArray(target?.files) ||
            target.files.length !== expected.length ||
            expected.some(
                (f, i) => f.path !== target.files[i]?.path || f.content !== target.files[i]?.content,
            )
        )
            throw Error(
                "The generated files differ from this report. Restore it against the exact same draft.",
            );
        const rows = target.observations;
        if (!rows || Array.isArray(rows) || typeof rows !== "object") throw invalid();
        const verified: Record<number, boolean[]> = {};
        for (const [i, values] of Object.entries(rows)) {
            if (
                !/^(0|[1-9]\d?)$/.test(i) ||
                Number(i) >= probes.length ||
                !Array.isArray(values) ||
                values.length > 3 ||
                values.some((v) => typeof v !== "boolean")
            )
                throw invalid();
            verified[Number(i)] = values;
        }
        decisions[host] = verified;
    }
    return { probes, decisions };
}
