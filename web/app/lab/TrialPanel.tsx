"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import {
    score,
    mergeReplies,
    trials,
    type Experiment,
    type Observation,
    type Observations,
} from "@/lib/lab/experiment";
import { Copy, Modal } from "../components/Studio";
import { Checks } from "./Checks";
import RunFile from "./RunFile";
import { fromLabel } from "./labels";

type Props = {
    input: Experiment;
    data: Observations;
    selected: string;
    select: (id: string) => void;
    record: (id: string, obs: Observation) => void;
    demo: boolean;
    live: boolean;
    busy: boolean;
};
export function TrialPanel({ input, data, selected, select, record, demo, live, busy }: Props) {
    const plan = trials(input);
    const index = plan.findIndex((t) => t.id === selected);
    const t = plan[index];
    if (!t) return null;
    const obs = data[t.id];
    const readOnly = demo || live || busy;
    const result = score(input.checks, obs);
    return (
        <Modal
            title={demo ? "Sample trial" : live ? "Model trial" : "Record agent output"}
            close={() => select("")}
        >
            <div className="st-stack">
                <div className="st-flex lab-navigation">
                    <button
                        className="st-btn"
                        aria-label="Previous trial"
                        disabled={!index}
                        onClick={() => select(plan[index - 1].id)}
                    >
                        <ChevronLeft />
                    </button>
                    <select aria-label="Choose a trial" value={t.id} onChange={(e) => select(e.target.value)}>
                        {plan.map((p, i) => (
                            <option key={p.id} value={p.id}>
                                {i + 1} · {fromLabel(p.agent)} · {p.condition.label} · {p.repeat}/
                                {input.repeats}
                                {score(input.checks, data[p.id]) != null ? " ✓" : ""}
                            </option>
                        ))}
                    </select>
                    <button
                        className="st-btn"
                        aria-label="Next trial"
                        disabled={index === plan.length - 1}
                        onClick={() => select(plan[index + 1].id)}
                    >
                        <ChevronRight />
                    </button>
                </div>
                <div className="st-flex st-between">
                    <strong>Exact input</strong>
                    <Copy text={t.condition.prompt} label="Copy input" />
                </div>
                <pre className="lab-input">{t.condition.prompt}</pre>
                {(input.nativeSkills || input.agentProfile) && (
                    <div className="st-callout">
                        <strong>
                            {t.condition.withProfile
                                ? "Agent profile files"
                                : t.files.length
                                  ? "Project skill files"
                                  : input.agentProfile
                                    ? "No trial files"
                                    : "Control · no added skills"}
                        </strong>
                        <p>
                            {t.files.length
                                ? "Before starting a fresh agent session, install only these trial files. Keep the prompt unchanged."
                                : "Use the same clean project without trial overlays."}
                        </p>
                        {t.files.map((f) => (
                            <details key={f.path} className="st-details">
                                <summary>{f.path}</summary>
                                <pre>{f.content}</pre>
                                <Copy text={f.content} />
                            </details>
                        ))}
                    </div>
                )}
                {!readOnly && (
                    <p className="st-muted">
                        Start a fresh {fromLabel(t.agent)} session. Keep tools and model fixed. Include only
                        the material above and paste the final reply or test evidence.
                    </p>
                )}
                {!readOnly && (
                    <RunFile
                        key={t.id}
                        target={t.agent}
                        current={obs}
                        save={(reply) => record(t.id, mergeReplies(data, { [t.id]: reply })[t.id])}
                    />
                )}
                <label className="st-field">
                    {demo ? "Illustrative response" : live ? "Model output" : "Agent output"}
                    <textarea
                        aria-label={demo ? "Illustrative response" : live ? "Model output" : "Agent output"}
                        maxLength={24000}
                        rows={5}
                        readOnly={readOnly}
                        placeholder={live ? "Awaiting model response" : "Paste the response here…"}
                        value={obs?.output ?? ""}
                        onChange={(e) => record(t.id, { source: "recorded", output: e.target.value })}
                    />
                </label>
                {t.files.length > 0 && obs?.output.trim() && (
                    <div className="st-field">
                        <label htmlFor="skill-use">
                            {t.condition.withProfile ? "Observed delegation" : "Observed skill use"}
                        </label>
                        <select
                            id="skill-use"
                            value={obs.skillUse ?? "unknown"}
                            onChange={(e) =>
                                record(t.id, { ...obs, skillUse: e.target.value as Observation["skillUse"] })
                            }
                        >
                            <option value="unknown">Unknown</option>
                            <option value="used">All used</option>
                            {t.files.length > 1 && <option value="partial">Some used</option>}
                            <option value="unused">None used</option>
                        </select>
                        <input
                            aria-label={
                                t.condition.withProfile ? "Delegation trace evidence" : "Skill trace evidence"
                            }
                            maxLength={600}
                            value={obs.skillEvidence ?? ""}
                            placeholder="Trace reference and skills loaded"
                            onChange={(e) => record(t.id, { ...obs, skillEvidence: e.target.value })}
                        />
                        <span className="st-muted">
                            Without a trace reference activation remains unknown. Activation does not affect
                            the score.
                        </span>
                    </div>
                )}
                <div className="st-flex st-between">
                    <strong>Checks</strong>
                    <span className="st-chip">
                        {result === null ? "Pending" : Number(result.toFixed(1)) + "%"}
                    </span>
                </div>
                <Checks
                    checks={input.checks}
                    observation={obs}
                    rate={demo ? undefined : (next) => record(t.id, next)}
                />
                {!demo && !busy && obs?.output.trim() && (
                    <details className="st-details">
                        <summary>Optional measured usage</summary>
                        <div className="lab-usage">
                            {(["inputTokens", "outputTokens", "cost", "ms", "reviewMinutes"] as const).map(
                                (key, i) => (
                                    <label key={key} className="st-field">
                                        {
                                            [
                                                "Input tokens",
                                                "Output tokens",
                                                "Cost (USD)",
                                                "Time (ms)",
                                                "Human edits (minutes)",
                                            ][i]
                                        }
                                        <input
                                            key={t.id}
                                            type="number"
                                            min={0}
                                            disabled={live && key !== "reviewMinutes"}
                                            step={key === "cost" || key === "reviewMinutes" ? "any" : 1}
                                            max={1e9}
                                            value={obs[key] ?? ""}
                                            onChange={(e) => {
                                                const n = e.target.valueAsNumber;
                                                if (e.target.validity.valid)
                                                    record(t.id, {
                                                        ...obs,
                                                        [key]: Number.isFinite(n) ? n : null,
                                                    });
                                            }}
                                        />
                                    </label>
                                ),
                            )}
                        </div>
                    </details>
                )}
                <div className="st-flex st-between">
                    <span className="st-muted">
                        Trial {index + 1} of {plan.length}
                    </span>
                    <button className="st-btn primary" onClick={() => select(plan[index + 1]?.id ?? "")}>
                        {index === plan.length - 1 ? "See results" : "Next trial"}
                        <ChevronRight />
                    </button>
                </div>
            </div>
        </Modal>
    );
}
