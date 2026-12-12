"use client";

import { useState } from "react";
import { ArrowRight, Check, Download, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { activationSummary, HOSTS, type Draft, type Host, type Probe } from "@/lib/authoring";
import {
    activationReport,
    restoreActivation,
    caseError,
    MAX_CASES,
    hosts,
    type ActivationSet,
} from "@/lib/activation";
import { downloadFile } from "../lib/downloadFile";
import { Copy } from "./Studio";

function ratio(count: number, total: number, empty = "No observations") {
    return total ? `${count}/${total} · ${Math.round((100 * count) / total)}%` : empty;
}

type Props = {
    draft: Draft;
    host: Host;
    state: ActivationSet;
    update: (s: ActivationSet) => void;
    openLab: (p: Probe) => void;
};
export default function ActivationTests({ draft, host, state, update, openLab }: Props) {
    const [query, setQuery] = useState("");
    const [check, setCheck] = useState("");
    const [activate, setActivate] = useState(true);
    const r = draft.report!;
    const { probes, decisions } = state;
    const rows = decisions[host] ?? {};
    const metrics = activationSummary(probes, rows);
    const activation = draft.kind === "agent" ? "delegation" : "activation";
    const hasWork =
        probes.length > r.probes.length ||
        hosts.some((h) => Object.values(decisions[h] ?? {}).some((a) => a.length));
    const next = { query: query.trim(), activate, ...(check.trim() ? { check: check.trim() } : {}) };
    const issue = caseError(probes, next);
    function setAttempts(i: number, answers: boolean[]) {
        update({ probes, decisions: { ...decisions, [host]: { ...rows, [i]: answers } } });
    }
    function save() {
        const report = activationReport(draft, host, state);
        downloadFile(
            JSON.stringify(report, null, 2),
            `${r.name}-${host}-activation.json`,
            "application/json",
        );
    }
    async function restore(file?: File) {
        if (!file || hasWork) return;
        try {
            if (file.size > 1_000_000) throw Error("Choose a report up to 1 MB.");
            update(restoreActivation(draft, await file.text()));
            toast.success("Restored the requests and observations for this draft.");
        } catch (e) {
            toast.error(e instanceof SyntaxError ? "Unable to read the JSON report." : (e as Error).message);
        }
    }
    return (
        <>
            <p>
                In a clean {HOSTS[host]} session, give the host only the request. Record {activation} from the
                trace, up to three attempts per case. Leave uncertain attempts blank.
            </p>
            <dl className="gen-rates">
                <div>
                    <dt>Expected {activation}</dt>
                    <dd>{ratio(metrics.hits, metrics.positive)}</dd>
                </div>
                <div>
                    <dt>False activations</dt>
                    <dd>{ratio(metrics.falseAlarms, metrics.negative)}</dd>
                </div>
            </dl>
            <details className="st-details">
                <summary>Compare hosts</summary>
                <div className="st-overflow">
                    <table>
                        <thead>
                            <tr>
                                <th>Host</th>
                                <th>Expected</th>
                                <th>False activations</th>
                                <th>Cases tried</th>
                            </tr>
                        </thead>
                        <tbody>
                            {hosts.map((h) => {
                                const data = decisions[h] ?? {};
                                const m = activationSummary(probes, data);
                                return (
                                    <tr key={h}>
                                        <td>{HOSTS[h]}</td>
                                        <td>{ratio(m.hits, m.positive, "—")}</td>
                                        <td>{ratio(m.falseAlarms, m.negative, "—")}</td>
                                        <td>
                                            {Object.values(data).filter((a) => a.length).length} /{" "}
                                            {probes.length}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
                <p className="st-muted">
                    Each attempt counts once. Repeat the same cases equally on each host. Rates describe
                    triggering only. Judge output quality separately in Agent Lab.
                </p>
            </details>
            <details className="st-details">
                <summary>
                    Add a test request · {probes.length} / {MAX_CASES}
                </summary>
                <div className="st-stack">
                    <label className="st-field">
                        Request for all hosts
                        <textarea
                            rows={3}
                            maxLength={800}
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Use an actual request that was hard to route…"
                        />
                    </label>
                    <div className="st-switch">
                        {[true, false].map((v) => (
                            <button
                                key={String(v)}
                                aria-pressed={activate === v}
                                onClick={() => setActivate(v)}
                            >
                                {v ? "Should trigger" : "Should skip"}
                            </button>
                        ))}
                    </div>
                    <label className="st-field">
                        Outcome check (optional)
                        <input
                            maxLength={250}
                            value={check}
                            onChange={(e) => setCheck(e.target.value)}
                            placeholder="What would prove this request was handled correctly?"
                        />
                    </label>
                    {query.trim() && issue && <p role="alert">{issue}</p>}
                    <button
                        disabled={!!issue}
                        className="st-btn"
                        onClick={() => {
                            update({ decisions, probes: [...probes, next] });
                            setQuery("");
                            setCheck("");
                            toast.success("Added this request for all three hosts.");
                        }}
                    >
                        Add to all hosts
                    </button>
                </div>
            </details>
            <div className="st-flex">
                <button className="st-btn small" onClick={save}>
                    <Download />
                    Save cases and observations
                </button>
                {!hasWork && (
                    <label className="st-btn small file-action">
                        <Upload />
                        Restore report
                        <input
                            type="file"
                            accept=".json,application/json"
                            aria-label="Restore activation report"
                            className="sr-only"
                            onChange={(e) => {
                                void restore(e.target.files?.[0]);
                                e.target.value = "";
                            }}
                        />
                    </label>
                )}
            </div>
            <p className="st-muted">
                Save before leaving the page. The private report contains all three hosts’ files, requests and
                observations. Restore it on the same draft with no new observations.
            </p>
            {probes.map((probe, i) => {
                const attempts = rows[i] ?? [];
                return (
                    <div key={i} className="gen-probe">
                        <div className="st-flex st-between">
                            <strong>
                                {probe.activate ? "Should trigger" : "Should skip"}
                                {i >= r.probes.length ? " · Custom" : ""}
                            </strong>
                            <Copy text={probe.query} />
                        </div>
                        <p>{probe.query}</p>
                        {probe.check && <p className="st-muted">Check · {probe.check}</p>}
                        <div className="st-flex">
                            {[true, false].map((value) => (
                                <button
                                    key={String(value)}
                                    className="st-btn small"
                                    disabled={attempts.length >= 3}
                                    onClick={() => setAttempts(i, [...attempts, value])}
                                >
                                    {value ? "Triggered" : "Skipped"}
                                </button>
                            ))}
                            <span className="st-count">
                                {attempts.length}/3 · {attempts.filter(Boolean).length} triggered
                            </span>
                            {!!attempts.length && (
                                <button
                                    className="st-btn quiet"
                                    aria-label="Undo last observation"
                                    onClick={() => setAttempts(i, attempts.slice(0, -1))}
                                >
                                    <RotateCcw />
                                </button>
                            )}
                        </div>
                        <button className="st-btn quiet link" onClick={() => openLab(probe)}>
                            Test outcome in Agent Lab <ArrowRight />
                        </button>
                    </div>
                );
            })}
            <details className="st-details">
                <summary>Outcome checks</summary>
                <ul>
                    {r.checks.map((c) => (
                        <li className="gen-check" key={c}>
                            <Check size={15} />
                            {c}
                        </li>
                    ))}
                </ul>
            </details>
        </>
    );
}
