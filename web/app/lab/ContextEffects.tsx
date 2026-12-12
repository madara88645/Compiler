import { useMessages } from "@/lib/i18n/Language";
import { signed, type report } from "@/lib/lab/experiment";

type Result = ReturnType<typeof report>[number];
type Difference = NonNullable<Result["bestEffect"]>;
const pct = (n: number | null) => (n == null ? "—" : Number(n.toFixed(1)) + "%");

function change(effect: Difference) {
    const tokens = effect.measuredTokens ?? effect.estimatedTokens;
    return (effect.measuredTokens == null ? "~" : "") + (tokens > 0 ? "+" : "") + tokens;
}

export function ContextEffects({ result }: { result: Result }) {
    const msg = useMessages();
    const levels = result.contextCurve;
    if (levels.length < 3) return null;
    const skills = !!levels[0].addSkills;
    return (
        <div className="st-stack lab-context">
            <h3>{msg("Context length")}</h3>
            <div className="st-overflow">
                <table>
                    <thead>
                        <tr>
                            <th>{msg("Prefix")}</th>
                            <th>{msg("Alone")}</th>
                            {skills && <th>{msg("With skills")}</th>}
                            {skills && <th>{msg("Skill Δ")}</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {levels.map((row) => (
                            <tr key={row.id}>
                                <td title={msg("{count} context characters", { count: row.chars })}>
                                    {row.percent}%
                                </td>
                                <td>{pct(row.plain)}</td>
                                {skills && <td>{pct(row.withSkills)}</td>}
                                {skills && <td>{signed(row.addSkills?.delta ?? null, msg)}</td>}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <details className="st-details">
                <summary>{msg("Cost of each extra section")}</summary>
                <div className="st-overflow">
                    <table>
                        <thead>
                            <tr>
                                <th>{msg("Step")}</th>
                                <th>{msg("Score Δ")}</th>
                                <th>{msg("Input Δ")}</th>
                                {skills && <th>{msg("Score Δ with skills")}</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {levels.slice(1).map((row, i) => (
                                <tr key={row.id}>
                                    <td>
                                        {levels[i].percent}–{row.percent}%
                                    </td>
                                    <td>{signed(row.addContext?.delta ?? null, msg)}</td>
                                    <td>{row.addContext ? change(row.addContext) : "—"}</td>
                                    {skills && <td>{signed(row.addContextToSkills?.delta ?? null, msg)}</td>}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p className="st-muted">
                    {msg(
                        "Each step adds the next part of the same context. Input Δ is the change in average input tokens without skills. A tilde means estimated. Length and content both change, so try another ordering on a fresh task.",
                    )}
                </p>
            </details>
        </div>
    );
}

export function PairedEffect({ effect }: { effect: Difference }) {
    const msg = useMessages();
    const count = effect.wins + effect.ties + effect.losses;
    return (
        <p className="st-muted">
            {msg("Versus prompt only ·")} {signed(effect.delta, msg)} · {change(effect)}{" "}
            {msg("input tokens per trial")}
            {effect.measuredTokens == null ? " " + msg("(estimate)") : ""}
            {count > 1 && (
                <>
                    <br />
                    {msg("Matched repeats ·")} {effect.wins} {msg("better,")} {effect.ties} {msg("tied,")}{" "}
                    {effect.losses} {msg("worse")}
                </>
            )}
        </p>
    );
}
