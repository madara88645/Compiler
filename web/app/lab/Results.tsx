"use client";

import { useMessages } from "@/lib/i18n/Language";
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
import { conditionLabel, fromLabel } from "./labels";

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
    const msg = useMessages();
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
                        {msg("Comparison")}
                    </h2>
                    <div className="st-flex">
                        {demo && <span className="st-chip gold">{msg("Sample data")}</span>}
                        <div className="st-switch">
                            <button
                                aria-label={msg("Show input sizes")}
                                aria-pressed={showInputs}
                                title={msg("Input sizes")}
                                onClick={() => setView(hasData ? "inputs" : "chart")}
                            >
                                <Layers />
                            </button>
                            <button
                                aria-label={msg("Show chart")}
                                aria-pressed={view === "chart" && !showInputs}
                                disabled={!hasData}
                                title={msg("Check scores")}
                                onClick={() => setView("chart")}
                            >
                                <BarChart3 />
                            </button>
                            <button
                                aria-label={msg("Show usage table")}
                                aria-pressed={view === "table"}
                                title={msg("Usage table")}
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
                            {msg("Profile test ·")} {input.agentProfile.name}
                            {msg(". Input estimates include the full")}{" "}
                            {fromLabel(base?.agent ?? "first target")}{" "}
                            {msg("files. Trace evidence shows whether the host delegated work.")}
                        </p>
                    )}
                    {input.nativeSkills && (
                        <p className="st-muted">
                            {msg(
                                "Project skill test · Estimates include the entire file. Actual loading depends on the agent. Record trace evidence for each trial.",
                            )}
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
                            {scored} / {plan.length} {msg("scored")}
                        </span>
                    </div>
                    {!base ? (
                        <p className="st-muted">{msg("Choose at least one target.")}</p>
                    ) : showInputs ? (
                        <InputBreakdown rows={base.rows} preview={(id) => choose(base.agent, id)} />
                    ) : view === "table" ? (
                        <div className="st-overflow">
                            <table>
                                <thead>
                                    <tr>
                                        <th>{msg("Setup")}</th>
                                        <th>{msg("Checks")}</th>
                                        <th>{msg("All pass")}</th>
                                        <th>{msg("In / out")}</th>
                                        <th>{msg("Cost")}</th>
                                        <th>{msg("Time")}</th>
                                        <th>{msg("USD / pass")}</th>
                                        <th>{msg("Edits")}</th>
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
                                                        {conditionLabel(msg, row.label)}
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
                                                        : Number(row.reviewMinutes.toFixed(2)) +
                                                          " " +
                                                          msg("min")}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                ))}
                            </table>
                            <p className="st-muted">
                                {msg(
                                    "Totals per setup. USD per pass divides total measured cost by the number of trials that passed every check. Edits are human correction time. Unknown values and zero-pass costs show a dash.",
                                )}
                            </p>
                        </div>
                    ) : (
                        <>
                            <div className="lab-axis">
                                <span>{msg("Checks met")}</span>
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
                                            <strong>{conditionLabel(msg, c.label)}</strong>
                                            <small>
                                                ~{c.estimate} {msg("tokens")}
                                            </small>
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
                                                            conditionLabel(msg, c.label) +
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
                                {msg("Select a bar to inspect the prompt, reply and individual checks.")}
                            </p>
                        </>
                    )}
                </div>
                <div className="lab-viz-footer st-flex st-between">
                    <button className="st-btn quiet" onClick={exportCSV} disabled={!hasData}>
                        <ArrowDownToLine />
                        {msg("Export CSV")}
                    </button>
                    <button
                        className="st-btn quiet link"
                        disabled={!plan.length}
                        onClick={() => inspect(plan[0].id)}
                    >
                        <ListChecks />
                        {msg("View trials")}
                        <ChevronRight />
                    </button>
                </div>
            </section>
            <section className="st-card lab-insight">
                <div className="st-card-head">
                    <h2>
                        <ChartNoAxesColumn />
                        {msg("What helped?")}
                    </h2>
                    <span className="st-count">{msg("Δ checks")}</span>
                </div>
                <div className="st-stack">
                    {results.some((r) => r.complete) && (
                        <details className="st-details">
                            <summary>
                                {msg("Input budget")} {budget && "· ~" + budget + " " + msg("tokens")}
                            </summary>
                            <label className="st-field">
                                {msg("Maximum estimated tokens per input")}
                                <input
                                    type="number"
                                    min="1"
                                    step="1"
                                    placeholder={msg("No limit")}
                                    value={budget}
                                    onChange={(e) => {
                                        if (e.target.validity.valid) setBudget(e.target.value);
                                    }}
                                />
                            </label>
                            <p>
                                {msg(
                                    "Filters the recommendations below using the same measurements. This does not limit model runs or spending.",
                                )}
                            </p>
                        </details>
                    )}
                    {results.map((r) => (
                        <div key={r.agent} className="lab-reco">
                            <div className="st-flex st-between">
                                <strong>{fromLabel(r.agent)}</strong>
                                {r.best && (
                                    <span className="lab-best">
                                        {conditionLabel(msg, r.best.label)} <ArrowUpRight size={14} />
                                    </span>
                                )}
                            </div>
                            {r.complete ? (
                                <>
                                    <div className="lab-gains">
                                        {r.promptLift != null && (
                                            <span>
                                                {msg("Revision")} <b>{signed(r.promptLift, msg)}</b>
                                            </span>
                                        )}
                                        {r.contextLift != null && (
                                            <span>
                                                <Layers />
                                                {msg("Context")} <b>{signed(r.contextLift, msg)}</b>
                                            </span>
                                        )}
                                        {r.skillLift != null && (
                                            <span>
                                                <FileSliders />
                                                {msg("Skills")} <b>{signed(r.skillLift, msg)}</b>
                                            </span>
                                        )}
                                        {r.combinedLift != null && (
                                            <span>
                                                {msg("Both")} <b>{signed(r.combinedLift, msg)}</b>
                                            </span>
                                        )}
                                    </div>
                                    {r.skillEffects.length > 1 && (
                                        <div className="st-overflow">
                                            <table>
                                                <thead>
                                                    <tr>
                                                        <th>{msg("Skill")}</th>
                                                        <th>{msg("Alone")}</th>
                                                        <th>{msg("With context")}</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {r.skillEffects.map((s) => (
                                                        <tr key={s.skill.name}>
                                                            <td>{s.skill.name}</td>
                                                            <td>{signed(s.alone, msg)}</td>
                                                            <td>{signed(s.withContext, msg)}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                    <ContextEffects result={r} />
                                    {input.agentProfile && r.agentEffect && (
                                        <div className="st-stack">
                                            <h3>{msg("Agent profile")}</h3>
                                            <div className="lab-gains">
                                                <span>
                                                    {msg("Alone")} <b>{signed(r.agentEffect.delta, msg)}</b>
                                                </span>
                                                {r.agentWithContext && (
                                                    <span>
                                                        {msg("On context")}{" "}
                                                        <b>{signed(r.agentWithContext.delta, msg)}</b>
                                                    </span>
                                                )}
                                            </div>
                                            {r.rows
                                                .filter((row) => row.withProfile)
                                                .map((row) => (
                                                    <p key={row.id}>
                                                        {conditionLabel(msg, row.label)} · {row.activated}{" "}
                                                        {msg("delegated,")} {row.verified - row.activated}{" "}
                                                        {msg("skipped,")} {input.repeats - row.verified}{" "}
                                                        {msg("unknown")}
                                                    </p>
                                                ))}
                                            <p className="st-muted">
                                                {msg(
                                                    "This measures availability. A delegation counts only when supported by a trace.",
                                                )}
                                            </p>
                                        </div>
                                    )}
                                    {input.nativeSkills && (
                                        <details className="st-details" open>
                                            <summary>{msg("Observed skill activation")}</summary>
                                            {r.rows
                                                .filter((c) => c.skillCount)
                                                .map((c) => (
                                                    <p key={c.id}>
                                                        {conditionLabel(msg, c.label)} ·{" "}
                                                        {c.verified
                                                            ? msg("{used} / {total} used at least one", {
                                                                  used: c.activated,
                                                                  total: c.verified,
                                                              }) +
                                                              (c.partial
                                                                  ? " " +
                                                                    msg("({count} partial)", {
                                                                        count: c.partial,
                                                                    })
                                                                  : "")
                                                            : msg("No trace evidence")}{" "}
                                                        · {input.repeats - c.verified} {msg("unknown")}
                                                    </p>
                                                ))}
                                            <p className="st-muted">
                                                {msg(
                                                    "Score changes measure availability. Only a trace reference counts as evidence of use.",
                                                )}
                                            </p>
                                        </details>
                                    )}
                                    {r.best ? (
                                        <>
                                            <p>
                                                {msg("Best tested fit")}
                                                {r.limited ? " " + msg("within budget") : ""} {msg("uses")}{" "}
                                                {r.best.withProfile && input.agentProfile?.name + ", "}
                                                {r.best.contextChars} {msg("context characters and")}{" "}
                                                {msg(
                                                    r.best.skillCount === 1
                                                        ? "{count} skill"
                                                        : "{count} skills",
                                                    { count: r.best.skillCount },
                                                )}{" "}
                                                (~{r.best.estimate} {msg("input tokens).")}{" "}
                                                {r.skillWithContext != null &&
                                                    msg(
                                                        "Adding skills to context changed the score by {change}.",
                                                        { change: signed(r.skillWithContext, msg) },
                                                    )}
                                            </p>
                                            <p className="st-muted">
                                                {pct(r.best.mean)} {msg("average ·")} {r.best.passed}/
                                                {input.repeats} {msg("fully passed ·")}{" "}
                                                {input.repeats === 1
                                                    ? msg("One trial, repeat to verify.")
                                                    : msg("Range {min}–{max}", {
                                                          min: pct(Math.min(...r.best.scores)),
                                                          max: pct(Math.max(...r.best.scores)),
                                                      })}
                                            </p>
                                            {r.bestEffect && <PairedEffect effect={r.bestEffect} />}
                                            {input.nativeSkills &&
                                                r.best.skillCount > 0 &&
                                                r.best.activated === 0 && (
                                                    <p>
                                                        {r.best.verified === input.repeats
                                                            ? msg(
                                                                  "No activation was observed in this setup. Check discovery and the skill description.",
                                                              )
                                                            : msg(
                                                                  "Confirm activation in the agent trace before attributing this result to a skill.",
                                                              )}
                                                    </p>
                                                )}
                                            {!demo && (
                                                <div className="st-flex">
                                                    <Copy
                                                        text={r.best.prompt}
                                                        label={
                                                            r.best.withProfile ||
                                                            (input.nativeSkills && r.best.skillCount)
                                                                ? msg("Copy prompt only")
                                                                : msg("Copy input")
                                                        }
                                                    />
                                                    {r.best.withProfile ? (
                                                        <button
                                                            className="st-btn small"
                                                            onClick={() => choose(r.agent, r.best!.id)}
                                                        >
                                                            {msg("View agent files")} <ArrowUpRight />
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
                                                            {msg("Use in project")} <ArrowUpRight />
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </>
                                    ) : (
                                        <p>
                                            {r.limited
                                                ? msg(
                                                      "No scoring setup fits this budget. Try a larger limit.",
                                                  )
                                                : msg(
                                                      "No checks passed. Review the task and criteria before adding more input.",
                                                  )}
                                        </p>
                                    )}
                                </>
                            ) : (
                                <p>
                                    {msg(
                                        "Complete {count} remaining trials or manual checks to see the effect.",
                                        { count: r.rows.reduce((n, row) => n + input.repeats - row.done, 0) },
                                    )}
                                </p>
                            )}
                        </div>
                    ))}
                    <details className="st-details">
                        <summary>{msg("How to read these numbers")}</summary>
                        <p>
                            {msg(
                                "Each check has equal weight. Scores average completed repeats. The chart shows no score until every repeat of a setup is rated. Deltas are percentage points versus",
                            )}{" "}
                            {input.compiled.trim()
                                ? msg("the revised prompt, with revision compared to the original")
                                : msg("the prompt alone")}
                            {msg(
                                ". A tie favors fewer estimated input tokens. Estimates use UTF-8 bytes divided by four.",
                            )}
                        </p>
                        <p>
                            {msg(
                                "“With context” measures the change from context alone. A dash means the comparison was unavailable. Text matches do not establish correctness. Repeat on different tasks with the same agent version, budget, tools and a fresh session.",
                            )}{" "}
                            {demo ? msg("Sample replies were written to demonstrate the calculation.") : ""}
                        </p>
                    </details>
                </div>
            </section>
        </div>
    );
}
