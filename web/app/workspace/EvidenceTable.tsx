import { useMessages } from "@/lib/i18n/Language";
import { BarChart3 } from "lucide-react";
import { signed } from "@/lib/lab/experiment";
import { evidenceAcrossTasks } from "@/lib/lab/evidence";
import type { ProjectBrief } from "@/lib/projects";
import { fromLabel } from "../lab/labels";

export default function EvidenceTable({
    rows,
    projects,
}: {
    rows: ReturnType<typeof evidenceAcrossTasks>;
    projects: ProjectBrief[];
}) {
    const msg = useMessages();
    if (!rows.length) return null;
    return (
        <details className="st-details wk-evidence" open>
            <summary>
                <BarChart3 />
                {msg("What worked across saved tasks")}
            </summary>
            <p>
                {msg(
                    "Mean change in checks met vs. the same prompt without the addition. “On context” compares against context alone. Positive / even / negative counts are per task.",
                )}
            </p>
            <div className="st-overflow">
                <table>
                    <thead>
                        <tr>
                            <th>{msg("Target")}</th>
                            <th>{msg("Change")}</th>
                            <th>{msg("Tasks")}</th>
                            <th>{msg("Average")}</th>
                            <th>{msg("Range")}</th>
                            <th>+ / = / −</th>
                            <th>{msg("Input Δ")}</th>
                            <th>{msg("Observed use")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row, i) => (
                            <tr key={i}>
                                <td>
                                    {fromLabel(row.agent)}
                                    <small>
                                        {[
                                            row.source === "model" ? "Model" : "Recorded",
                                            projects.find((p) => p.id === row.project)?.name || row.project,
                                            row.origin,
                                        ]
                                            .filter(Boolean)
                                            .join(" · ")}
                                    </small>
                                </td>
                                <td>
                                    {row.detail ? (
                                        <details>
                                            <summary>{row.label}</summary>
                                            <pre>{row.detail}</pre>
                                        </details>
                                    ) : (
                                        row.label
                                    )}
                                </td>
                                <td>{row.count}</td>
                                <td className={row.mean > 0 ? "positive" : row.mean < 0 ? "negative" : ""}>
                                    {signed(row.mean, msg)}
                                </td>
                                <td>
                                    {row.count === 1
                                        ? msg("Single task")
                                        : msg("{low} to {high}", {
                                              low: signed(row.min, msg),
                                              high: signed(row.max, msg),
                                          })}
                                </td>
                                <td>
                                    {row.helped} / {row.neutral} / {row.hurt}
                                </td>
                                <td>
                                    {row.extraTokens > 0 ? "+" : ""}
                                    {row.extraTokens.toLocaleString("en-US")} {msg("tok")}
                                </td>
                                <td>
                                    {row.offered ? (
                                        <>
                                            {row.verified
                                                ? msg("{count} / {total} traced", {
                                                      count: row.activated,
                                                      total: row.verified,
                                                  })
                                                : msg("No trace")}
                                            <small>
                                                {row.offered - row.verified} {msg("unknown")}
                                            </small>
                                        </>
                                    ) : (
                                        "—"
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <p className="st-muted">
                {msg(
                    "Each original prompt counts once using its latest complete snapshot. Expand a file to check its exact version. Input Δ estimates the average change in tokens per trial, counting whole files. Observed use counts traces showing a skill ran or an agent was delegated work, out of trials with evidence. Unknown trials stay separate. Results depend on the selected tasks, checks and agent settings.",
                )}
            </p>
        </details>
    );
}
