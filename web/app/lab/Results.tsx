"use client";

import { formatUsd } from "@/lib/money";
import { useState } from "react";
import {
    ArrowDownToLine,
    ArrowUpRight,
    BarChart3,
    ChevronRight,
    Layers,
    ListChecks,
    ChartNoAxesColumn,
    Table2,
    FileSliders,
} from "lucide-react";
import {
    report,
    score,
    signed,
    trials,
    type Condition,
    type Experiment,
    type Observations,
} from "@/lib/lab/experiment";
import { Copy } from "../components/Studio";
import { downloadFile } from "../lib/downloadFile";
import { InputBreakdown } from "./InputBreakdown";
import { ContextEffects, PairedEffect } from "./ContextEffects";
import { fromLabel } from "./labels";

const pct = (n: number | null) => (n === null ? "—" : Number(n.toFixed(1)) + "%");
export function Results({
    input,
    data,
    inspect,
    demo,
    applySetup,
}: {
    input: Experiment;
    data: Observations;
    inspect: (id: string) => void;
    demo: boolean;
    applySetup: (choice: { agent: string; condition: Condition }) => void;
}) {
    const [view, setView] = useState<"chart" | "inputs" | "table">("chart");
    const [budget, setBudget] = useState("");
    const results = report(input, data, budget ? Number(budget) : Infinity);
    const plan = trials(input);
    const base = results[0];
    const scored = results.reduce((n, r) => n + r.rows.reduce((total, row) => total + row.done, 0), 0);
    const hasData = Object.values(data).some((item) => item.output.trim());
    const showInputs = view === "inputs" || (view === "chart" && !hasData);
    function exportCSV() {
        const cells = [
            [
                "Agent",
                "Setup",
                "Scored",
                "Checks met (%)",
                "Trials meeting all checks",
                "Min (%)",
                "Max (%)",
                "Estimated input tokens per trial",
                "Total input tokens",
                "Total output tokens",
                "Total USD",
                "Total ms",
                "USD per full pass",
                "Human edit minutes",
                "Context characters",
                "Skills",
                "Delivery",
                "Trials with any activation",
                "Trials with trace evidence",
                "Source",
            ],
            ...results.flatMap((r) =>
                r.rows.map((row) => [
                    r.agent,
                    row.label,
                    row.done,
                    row.mean?.toFixed(2),
                    row.passed,
                    row.complete ? Math.min(...row.scores) : null,
                    row.complete ? Math.max(...row.scores) : null,
                    row.estimate,
                    row.inputTokens,
                    row.outputTokens,
                    row.totalCost,
                    row.elapsed,
                    row.costPerPass,
                    row.reviewMinutes,
                    row.contextChars,
                    row.selected.map((s) => s.name).join(", "),
                    row.withProfile ? "agent files" : input.nativeSkills ? "files" : "inline",
                    row.withProfile || (input.nativeSkills && row.skillCount) ? row.activated : null,
                    row.withProfile || (input.nativeSkills && row.skillCount) ? row.verified : null,
                    demo
                        ? "example"
                        : data[plan.find((t) => t.agent === r.agent && t.condition.id === row.id)?.id ?? ""]
                              ?.source,
                ]),
            ),
        ];
        const csv = cells
            .map((row) =>
                row
                    .map((v) => {
                        const text = String(v ?? "");
                        return '"' + (/^\s*[=+\-@]/.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"';
                    })
                    .join(","),
            )
            .join("\r\n");
        downloadFile(csv, "compiler-comparison.csv", "text/csv;charset=utf-8");
    }
    const choose = (agent: string, id: string) => {
        const items = plan.filter((t) => t.agent === agent && t.condition.id === id);
        inspect((items.find((t) => score(input.checks, data[t.id]) == null) ?? items[0]).id);
    };
    return (
        <div className="st-stack lab-results" id="results">
            <section className="st-card">
                <div className="st-card-head">
                    <h2>
                        <BarChart3 />
                        Comparison
                    </h2>
                    <div className="st-flex">
                        {demo && <span className="st-chip gold">Sample data</span>}
                        <div className="st-switch">
                            <button
                                aria-label="Show input sizes"
                                aria-pressed={showInputs}
                                title="Input sizes"
                                onClick={() => setView(hasData ? "inputs" : "chart")}
                            >
                                <Layers />
                            </button>
                            <button
                                aria-label="Show chart"
                                aria-pressed={view === "chart" && !showInputs}
                                disabled={!hasData}
                                title="Check scores"
                                onClick={() => setView("chart")}
                            >
                                <BarChart3 />
                            </button>
                            <button
                                aria-label="Show usage table"
                                aria-pressed={view === "table"}
                                title="Usage table"
                                onClick={() => setView("table")}
                            >
                                <Table2 />
                            </button>
                        </div>
                    </div>
                </div>
                <div className="lab-viz">
                    {input.agentProfile && (
                        <p className="st-muted">
                            Profile test · {input.agentProfile.name}. Input estimates include the full{" "}
                            {fromLabel(base?.agent ?? "first target")} files. Trace evidence shows whether the
                            host delegated work.
                        </p>
                    )}
                    {input.nativeSkills && (
                        <p className="st-muted">
                            Project skill test · Estimates include the entire file. Actual loading depends on
                            the agent. Record trace evidence for each trial.
                        </p>
                    )}
                    <div className="st-flex st-between">
                        <div className="lab-legend">
                            {results.map((r, i) => (
                                <span key={r.agent}>
                                    {!showInputs && <i className={"agent-" + i} />}
                                    {fromLabel(r.agent)}
                                </span>
                            ))}
                        </div>
                        <span className="st-count">
                            {scored} / {plan.length} scored
                        </span>
                    </div>
                    {!base ? (
                        <p className="st-muted">Choose at least one target.</p>
                    ) : showInputs ? (
                        <InputBreakdown rows={base.rows} preview={(id) => choose(base.agent, id)} />
                    ) : view === "table" ? (
                        <div className="st-overflow">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Setup</th>
                                        <th>Checks</th>
                                        <th>All pass</th>
                                        <th>In / out</th>
                                        <th>Cost</th>
                                        <th>Time</th>
                                        <th>USD / pass</th>
                                        <th>Edits</th>
                                    </tr>
                                </thead>
                                {results.map((r) => (
                                    <tbody key={r.agent}>
                                        <tr>
                                            <th colSpan={8}>{fromLabel(r.agent)}</th>
                                        </tr>
                                        {r.rows.map((row) => (
                                            <tr key={row.id}>
                                                <td>
                                                    <button onClick={() => choose(r.agent, row.id)}>
                                                        {row.label}
                                                    </button>
                                                </td>
                                                <td>
                                                    {pct(row.mean)}
                                                    {row.complete && input.repeats > 1 && (
                                                        <small className="lab-range">
                                                            {pct(Math.min(...row.scores))}–
                                                            {pct(Math.max(...row.scores))}
                                                        </small>
                                                    )}
                                                </td>
                                                <td>
                                                    {row.passed}/{row.done}
                                                </td>
                                                <td>
                                                    {row.inputTokens ?? "—"} / {row.outputTokens ?? "—"}
                                                </td>
                                                <td>
                                                    {row.totalCost == null ? "—" : formatUsd(row.totalCost)}
                                                </td>
                                                <td>
                                                    {row.elapsed == null
                                                        ? "—"
                                                        : (row.elapsed / 1000).toFixed(2) + "s"}
                                                </td>
                                                <td>
                                                    {row.costPerPass == null
                                                        ? "—"
                                                        : formatUsd(row.costPerPass)}
                                                </td>
                                                <td>
                                                    {row.reviewMinutes == null
                                                        ? "—"
                                                        : Number(row.reviewMinutes.toFixed(2)) + " min"}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                ))}
                            </table>
                            <p className="st-muted">
                                Totals per setup. USD per pass divides total measured cost by the number of
                                trials that passed every check. Edits are human correction time. Unknown
                                values and zero-pass costs show a dash.
                            </p>
                        </div>
                    ) : (
                        <>
                            <div className="lab-axis">
                                <span>Checks met</span>
                                <div>
                                    {["0", "25", "50", "75", "100"].map((t) => (
                                        <span key={t}>{t}%</span>
                                    ))}
                                </div>
                                <span />
                            </div>
                            <div className="lab-chart">
                                {base.rows.map((c, k) => (
                                    <div key={c.id} className="lab-chart-row">
                                        <div>
                                            <strong>{c.label}</strong>
                                            <small>~{c.estimate} tokens</small>
                                        </div>
                                        <div className="lab-bars">
                                            {results.map((r, i) => {
                                                const row = r.rows[k];
                                                const width = row.mean ?? 0;
                                                const label = pct(row.mean);
                                                return (
                                                    <button
                                                        className="lab-bar"
                                                        key={r.agent}
                                                        onClick={() => choose(r.agent, c.id)}
                                                        aria-label={
                                                            fromLabel(r.agent) +
                                                            " · " +
                                                            c.label +
                                                            " · " +
                                                            label
                                                        }
                                                    >
                                                        <span className="lab-track">
                                                            <i
                                                                className={"agent-" + i}
                                                                style={{ width: width + "%" }}
                                                            />
                                                        </span>
                                                        <span>{label}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <p className="st-muted">
                                Select a bar to inspect the prompt, reply and individual checks.
                            </p>
                        </>
                    )}
                </div>
                <div className="lab-viz-footer st-flex st-between">
                    <button className="st-btn quiet" onClick={exportCSV} disabled={!hasData}>
                        <ArrowDownToLine />
                        Export CSV
                    </button>
                    <button
                        className="st-btn quiet link"
                        disabled={!plan.length}
                        onClick={() => inspect(plan[0].id)}
                    >
                        <ListChecks />
                        View trials
                        <ChevronRight />
                    </button>
                </div>
            </section>
            <section className="st-card lab-insight">
                <div className="st-card-head">
                    <h2>
                        <ChartNoAxesColumn />
                        What helped?
                    </h2>
                    <span className="st-count">Δ checks</span>
                </div>
                <div className="st-stack">
                    {results.some((r) => r.complete) && (
                        <details className="st-details">
                            <summary>Input budget {budget && "· ~" + budget + " tokens"}</summary>
                            <label className="st-field">
                                Maximum estimated tokens per input
                                <input
                                    type="number"
                                    min="1"
                                    step="1"
                                    placeholder="No limit"
                                    value={budget}
                                    onChange={(e) => {
                                        if (e.target.validity.valid) setBudget(e.target.value);
                                    }}
                                />
                            </label>
                            <p>
                                Filters the recommendations below using the same measurements. This does not
                                limit model runs or spending.
                            </p>
                        </details>
                    )}
                    {results.map((r) => (
                        <div key={r.agent} className="lab-reco">
                            <div className="st-flex st-between">
                                <strong>{fromLabel(r.agent)}</strong>
                                {r.best && (
                                    <span className="lab-best">
                                        {r.best.label} <ArrowUpRight size={14} />
                                    </span>
                                )}
                            </div>
                            {r.complete ? (
                                <>
                                    <div className="lab-gains">
                                        {r.promptLift != null && (
                                            <span>
                                                Revision <b>{signed(r.promptLift)}</b>
                                            </span>
                                        )}
                                        {r.contextLift != null && (
                                            <span>
                                                <Layers />
                                                Context <b>{signed(r.contextLift)}</b>
                                            </span>
                                        )}
                                        {r.skillLift != null && (
                                            <span>
                                                <FileSliders />
                                                Skills <b>{signed(r.skillLift)}</b>
                                            </span>
                                        )}
                                        {r.combinedLift != null && (
                                            <span>
                                                Both <b>{signed(r.combinedLift)}</b>
                                            </span>
                                        )}
                                    </div>
                                    {r.skillEffects.length > 1 && (
                                        <div className="st-overflow">
                                            <table>
                                                <thead>
                                                    <tr>
                                                        <th>Skill</th>
                                                        <th>Alone</th>
                                                        <th>With context</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {r.skillEffects.map((s) => (
                                                        <tr key={s.skill.name}>
                                                            <td>{s.skill.name}</td>
                                                            <td>{signed(s.alone)}</td>
                                                            <td>{signed(s.withContext)}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                    <ContextEffects result={r} />
                                    {input.agentProfile && r.agentEffect && (
                                        <div className="st-stack">
                                            <h3>Agent profile</h3>
                                            <div className="lab-gains">
                                                <span>
                                                    Alone <b>{signed(r.agentEffect.delta)}</b>
                                                </span>
                                                {r.agentWithContext && (
                                                    <span>
                                                        On context <b>{signed(r.agentWithContext.delta)}</b>
                                                    </span>
                                                )}
                                            </div>
                                            {r.rows
                                                .filter((row) => row.withProfile)
                                                .map((row) => (
                                                    <p key={row.id}>
                                                        {row.label} · {row.activated} delegated,{" "}
                                                        {row.verified - row.activated} skipped,{" "}
                                                        {input.repeats - row.verified} unknown
                                                    </p>
                                                ))}
                                            <p className="st-muted">
                                                This measures availability. A delegation counts only when
                                                supported by a trace.
                                            </p>
                                        </div>
                                    )}
                                    {input.nativeSkills && (
                                        <details className="st-details" open>
                                            <summary>Observed skill activation</summary>
                                            {r.rows
                                                .filter((c) => c.skillCount)
                                                .map((c) => (
                                                    <p key={c.id}>
                                                        {c.label} ·{" "}
                                                        {c.verified
                                                            ? c.activated +
                                                              " / " +
                                                              c.verified +
                                                              " used at least one" +
                                                              (c.partial
                                                                  ? " (" + c.partial + " partial)"
                                                                  : "")
                                                            : "No trace evidence"}{" "}
                                                        · {input.repeats - c.verified} unknown
                                                    </p>
                                                ))}
                                            <p className="st-muted">
                                                Score changes measure availability. Only a trace reference
                                                counts as evidence of use.
                                            </p>
                                        </details>
                                    )}
                                    {r.best ? (
                                        <>
                                            <p>
                                                Best tested fit{r.limited ? " within budget" : ""} uses{" "}
                                                {r.best.withProfile && input.agentProfile?.name + ", "}
                                                {r.best.contextChars} context characters and{" "}
                                                {r.best.skillCount} skill{r.best.skillCount === 1 ? "" : "s"}{" "}
                                                (~{r.best.estimate} input tokens).{" "}
                                                {r.skillWithContext != null &&
                                                    `Adding skills to context changed the score by ${signed(r.skillWithContext)}.`}
                                            </p>
                                            <p className="st-muted">
                                                {pct(r.best.mean)} average · {r.best.passed}/{input.repeats}{" "}
                                                fully passed ·{" "}
                                                {input.repeats === 1
                                                    ? "One trial, repeat to verify."
                                                    : `Range ${pct(Math.min(...r.best.scores))}–${pct(Math.max(...r.best.scores))}`}
                                            </p>
                                            {r.bestEffect && <PairedEffect effect={r.bestEffect} />}
                                            {input.nativeSkills &&
                                                r.best.skillCount > 0 &&
                                                r.best.activated === 0 && (
                                                    <p>
                                                        {r.best.verified === input.repeats
                                                            ? "No activation was observed in this setup. Check discovery and the skill description."
                                                            : "Confirm activation in the agent trace before attributing this result to a skill."}
                                                    </p>
                                                )}
                                            {!demo && (
                                                <div className="st-flex">
                                                    <Copy
                                                        text={r.best.prompt}
                                                        label={
                                                            r.best.withProfile ||
                                                            (input.nativeSkills && r.best.skillCount)
                                                                ? "Copy prompt only"
                                                                : "Copy input"
                                                        }
                                                    />
                                                    {r.best.withProfile ? (
                                                        <button
                                                            className="st-btn small"
                                                            onClick={() => choose(r.agent, r.best!.id)}
                                                        >
                                                            View agent files <ArrowUpRight />
                                                        </button>
                                                    ) : (
                                                        <button
                                                            className="st-btn small"
                                                            onClick={() =>
                                                                applySetup({
                                                                    agent: r.agent,
                                                                    condition: r.best!,
                                                                })
                                                            }
                                                        >
                                                            Use in project <ArrowUpRight />
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </>
                                    ) : (
                                        <p>
                                            {r.limited
                                                ? "No scoring setup fits this budget. Try a larger limit."
                                                : "No checks passed. Review the task and criteria before adding more input."}
                                        </p>
                                    )}
                                </>
                            ) : (
                                <p>
                                    Complete {r.rows.reduce((n, row) => n + input.repeats - row.done, 0)}{" "}
                                    remaining trials or manual checks to see the effect.
                                </p>
                            )}
                        </div>
                    ))}
                    <details className="st-details">
                        <summary>How to read these numbers</summary>
                        <p>
                            Each check has equal weight. Scores average completed repeats. The chart shows no
                            score until every repeat of a setup is rated. Deltas are percentage points versus{" "}
                            {input.compiled.trim()
                                ? "the revised prompt, with revision compared to the original"
                                : "the prompt alone"}
                            . A tie favors fewer estimated input tokens. Estimates use UTF-8 bytes divided by
                            four.
                        </p>
                        <p>
                            “With context” measures the change from context alone. A dash means the comparison
                            was unavailable. Text matches do not establish correctness. Repeat on different
                            tasks with the same agent version, budget, tools and a fresh session.{" "}
                            {demo ? "Sample replies were written to demonstrate the calculation." : ""}
                        </p>
                    </details>
                </div>
            </section>
        </div>
    );
}
