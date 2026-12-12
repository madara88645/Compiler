import { signed, type report } from "@/lib/lab/experiment";

type Result = ReturnType<typeof report>[number];
type Difference = NonNullable<Result["bestEffect"]>;
const pct = (n: number | null) => (n == null ? "—" : Number(n.toFixed(1)) + "%");

function change(effect: Difference) {
    const tokens = effect.measuredTokens ?? effect.estimatedTokens;
    return (effect.measuredTokens == null ? "~" : "") + (tokens > 0 ? "+" : "") + tokens;
}

export function ContextEffects({ result }: { result: Result }) {
    const levels = result.contextCurve;
    if (levels.length < 3) return null;
    const skills = !!levels[0].addSkills;
    return (
        <div className="st-stack lab-context">
            <h3>Context length</h3>
            <div className="st-overflow">
                <table>
                    <thead>
                        <tr>
                            <th>Prefix</th>
                            <th>Alone</th>
                            {skills && <th>With skills</th>}
                            {skills && <th>Skill Δ</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {levels.map((row) => (
                            <tr key={row.id}>
                                <td title={row.chars + " context characters"}>{row.percent}%</td>
                                <td>{pct(row.plain)}</td>
                                {skills && <td>{pct(row.withSkills)}</td>}
                                {skills && <td>{signed(row.addSkills?.delta ?? null)}</td>}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <details className="st-details">
                <summary>Cost of each extra section</summary>
                <div className="st-overflow">
                    <table>
                        <thead>
                            <tr>
                                <th>Step</th>
                                <th>Score Δ</th>
                                <th>Input Δ</th>
                                {skills && <th>Score Δ with skills</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {levels.slice(1).map((row, i) => (
                                <tr key={row.id}>
                                    <td>
                                        {levels[i].percent}–{row.percent}%
                                    </td>
                                    <td>{signed(row.addContext?.delta ?? null)}</td>
                                    <td>{row.addContext ? change(row.addContext) : "—"}</td>
                                    {skills && <td>{signed(row.addContextToSkills?.delta ?? null)}</td>}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p className="st-muted">
                    Each step adds the next part of the same context. Input Δ is the change in average input
                    tokens without skills. A tilde means estimated. Length and content both change, so try
                    another ordering on a fresh task.
                </p>
            </details>
        </div>
    );
}

export function PairedEffect({ effect }: { effect: Difference }) {
    const count = effect.wins + effect.ties + effect.losses;
    return (
        <p className="st-muted">
            Versus prompt only · {signed(effect.delta)} · {change(effect)} input tokens per trial
            {effect.measuredTokens == null ? " (estimate)" : ""}
            {count > 1 && (
                <>
                    <br />
                    Matched repeats · {effect.wins} better, {effect.ties} tied, {effect.losses} worse
                </>
            )}
        </p>
    );
}
