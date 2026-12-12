import { conditionLabel } from "./labels";
import { useMessages } from "@/lib/i18n/Language";
import type { report } from "@/lib/lab/experiment";

type Rows = ReturnType<typeof report>[number]["rows"];

// Subtract adjacent rows rather than estimating each chunk separately.
// This includes section headers, file contents and rounding in the right layer.
export function inputBreakdown(rows: Rows) {
    return rows.map((row) => {
        const base = rows.find((c) => c.instruction === row.instruction && !c.context && !c.skillCount)!;
        const contextual = rows.find(
            (c) => c.instruction === row.instruction && c.context === row.context && !c.skillCount,
        )!;
        const extra = row.estimate - contextual.estimate;
        const parts = [base.estimate, contextual.estimate - base.estimate, row.withProfile ? 0 : extra];
        if (row.withProfile) parts.push(extra);
        return { id: row.id, label: row.label, parts, total: row.estimate };
    });
}

export function InputBreakdown({ rows, preview }: { rows: Rows; preview: (id: string) => void }) {
    const msg = useMessages();
    const estimates = inputBreakdown(rows);
    const labels = [
        "Prompt",
        "Context",
        "Skills",
        ...(rows.some((r) => r.withProfile) ? ["Profile"] : []),
    ].map((name) => msg(name));
    const max = Math.max(...estimates.map((r) => r.total), 1);
    return (
        <div className="lab-chart lab-breakdown">
            <div className="st-flex st-between">
                <span>{msg("Estimated input tokens")}</span>
                <div className="lab-legend">
                    {labels.map((name, i) => (
                        <span key={name}>
                            <i className={"part-" + i} />
                            {name}
                        </span>
                    ))}
                </div>
            </div>
            {estimates.map((row) => {
                const description = row.parts
                    .map((n, k) => (n ? labels[k] + " " + n : ""))
                    .filter(Boolean)
                    .join(" · ");
                return (
                    <button
                        className="lab-chart-row"
                        key={row.id}
                        onClick={() => preview(row.id)}
                        aria-label={
                            conditionLabel(msg, row.label) +
                            " · ~" +
                            row.total +
                            " " +
                            msg("tokens") +
                            " · " +
                            description
                        }
                        title={description}
                    >
                        <strong>{conditionLabel(msg, row.label)}</strong>
                        <span className="lab-input-segments">
                            <span className="lab-track">
                                {row.parts.map(
                                    (n, k) =>
                                        !!n && (
                                            <i
                                                key={k}
                                                className={"part-" + k}
                                                style={{ width: (n * 100) / max + "%" }}
                                            />
                                        ),
                                )}
                            </span>
                            <span>~{row.total}</span>
                        </span>
                    </button>
                );
            })}
            <p className="st-muted">
                {msg(
                    "Estimates are per trial. Select a row to preview a trial. Scores appear once responses are rated.",
                )}
            </p>
        </div>
    );
}
