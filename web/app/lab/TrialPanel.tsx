"use client";

import { useMessages } from "@/lib/i18n/Language";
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
import { conditionLabel, fromLabel } from "./labels";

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
    const msg = useMessages();
    const plan = trials(input);
    const index = plan.findIndex((t) => t.id === selected);
    const t = plan[index];
    if (!t) return null;
    const obs = data[t.id];
    const readOnly = demo || live || busy;
    const result = score(input.checks, obs);
    return (
        <Modal
            title={demo ? msg("Sample trial") : live ? msg("Model trial") : msg("Record agent output")}
            close={() => select("")}
        >
            <div className="st-stack">
                <div className="st-flex lab-navigation">
                    <button
                        className="st-btn"
                        aria-label={msg("Previous trial")}
                        disabled={!index}
                        onClick={() => select(plan[index - 1].id)}
                    >
                        <ChevronLeft />
                    </button>
                    <select
                        aria-label={msg("Choose a trial")}
                        value={t.id}
                        onChange={(e) => select(e.target.value)}
                    >
                        {plan.map((p, i) => (
                            <option key={p.id} value={p.id}>
                                {i + 1} · {fromLabel(p.agent)} · {conditionLabel(msg, p.condition.label)} ·{" "}
                                {p.repeat}/{input.repeats}
                                {score(input.checks, data[p.id]) != null ? " ✓" : ""}
                            </option>
                        ))}
                    </select>
                    <button
                        className="st-btn"
                        aria-label={msg("Next trial")}
                        disabled={index === plan.length - 1}
                        onClick={() => select(plan[index + 1].id)}
                    >
                        <ChevronRight />
                    </button>
                </div>
                <div className="st-flex st-between">
                    <strong>{msg("Exact input")}</strong>
                    <Copy text={t.condition.prompt} label={msg("Copy input")} />
                </div>
                <pre className="lab-input">{t.condition.prompt}</pre>
                {(input.nativeSkills || input.agentProfile) && (
                    <div className="st-callout">
                        <strong>
                            {t.condition.withProfile
                                ? msg("Agent profile files")
                                : t.files.length
                                  ? msg("Project skill files")
                                  : input.agentProfile
                                    ? msg("No trial files")
                                    : msg("Control · no added skills")}
                        </strong>
                        <p>
                            {t.files.length
                                ? msg(
                                      "Before starting a fresh agent session, install only these trial files. Keep the prompt unchanged.",
                                  )
                                : msg("Use the same clean project without trial overlays.")}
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
                        {msg("Start a fresh")} {fromLabel(t.agent)}{" "}
                        {msg(
                            "session. Keep tools and model fixed. Include only the material above and paste the final reply or test evidence.",
                        )}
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
                    {demo ? msg("Illustrative response") : live ? msg("Model output") : msg("Agent output")}
                    <textarea
                        aria-label={
                            demo
                                ? msg("Illustrative response")
                                : live
                                  ? msg("Model output")
                                  : msg("Agent output")
                        }
                        maxLength={24000}
                        rows={5}
                        readOnly={readOnly}
                        placeholder={live ? msg("Awaiting model response") : msg("Paste the response here…")}
                        value={obs?.output ?? ""}
                        onChange={(e) => record(t.id, { source: "recorded", output: e.target.value })}
                    />
                </label>
                {t.files.length > 0 && obs?.output.trim() && (
                    <div className="st-field">
                        <label htmlFor="skill-use">
                            {t.condition.withProfile ? msg("Observed delegation") : msg("Observed skill use")}
                        </label>
                        <select
                            id="skill-use"
                            value={obs.skillUse ?? "unknown"}
                            onChange={(e) =>
                                record(t.id, { ...obs, skillUse: e.target.value as Observation["skillUse"] })
                            }
                        >
                            <option value="unknown">{msg("Unknown")}</option>
                            <option value="used">{msg("All used")}</option>
                            {t.files.length > 1 && <option value="partial">{msg("Some used")}</option>}
                            <option value="unused">{msg("None used")}</option>
                        </select>
                        <input
                            aria-label={
                                t.condition.withProfile
                                    ? msg("Delegation trace evidence")
                                    : msg("Skill trace evidence")
                            }
                            maxLength={600}
                            value={obs.skillEvidence ?? ""}
                            placeholder={msg("Trace reference and skills loaded")}
                            onChange={(e) => record(t.id, { ...obs, skillEvidence: e.target.value })}
                        />
                        <span className="st-muted">
                            {msg(
                                "Without a trace reference activation remains unknown. Activation does not affect the score.",
                            )}
                        </span>
                    </div>
                )}
                <div className="st-flex st-between">
                    <strong>{msg("Checks")}</strong>
                    <span className="st-chip">
                        {result === null ? msg("Pending") : Number(result.toFixed(1)) + "%"}
                    </span>
                </div>
                <Checks
                    checks={input.checks}
                    observation={obs}
                    rate={demo ? undefined : (next) => record(t.id, next)}
                />
                {!demo && !busy && obs?.output.trim() && (
                    <details className="st-details">
                        <summary>{msg("Optional measured usage")}</summary>
                        <div className="lab-usage">
                            {(["inputTokens", "outputTokens", "cost", "ms", "reviewMinutes"] as const).map(
                                (key, i) => (
                                    <label key={key} className="st-field">
                                        {msg(
                                            [
                                                "Input tokens",
                                                "Output tokens",
                                                "Cost (USD)",
                                                "Time (ms)",
                                                "Human edits (minutes)",
                                            ][i],
                                        )}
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
                        {msg("Trial")} {index + 1} {msg("of")} {plan.length}
                    </span>
                    <button className="st-btn primary" onClick={() => select(plan[index + 1]?.id ?? "")}>
                        {index === plan.length - 1 ? msg("See results") : msg("Next trial")}
                        <ChevronRight />
                    </button>
                </div>
            </div>
        </Modal>
    );
}
