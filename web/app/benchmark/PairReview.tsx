"use client";

import { useMessages } from "@/lib/i18n/Language";
import { useState } from "react";
import { ArrowRight, ClipboardCheck, Download, FileText } from "lucide-react";
import { toast } from "sonner";
import {
    assess,
    blank,
    checksFor,
    score,
    trials,
    validate,
    type Observation,
    type Observations,
} from "@/lib/lab/experiment";
import { handOff } from "@/lib/lab/records";
import { Checks } from "../lab/Checks";
import BlindReview from "../lab/BlindReview";
import { downloadFile } from "../lib/downloadFile";

const defaultChecks = [
    "? The answer completes the requested task.",
    "? Each factual claim is supported or qualified.",
    "? The answer respects all explicit constraints.",
];

type Props = { initialTask: string };
type Side = "raw" | "revised";
const sides: Side[] = ["raw", "revised"];
const names = { raw: "Original", revised: "Revised" };

export default function PairReview({ initialTask }: Props) {
    const msg = useMessages();
    const [editedTask, setTask] = useState<string | null>(null);
    const task = editedTask ?? initialTask;
    const [revision, setRevision] = useState("");
    const [editedChecks, setChecks] = useState<string>();
    const checks = editedChecks ?? defaultChecks.map((line) => msg(line)).join("\n");
    const [answer, setAnswer] = useState({ raw: "", revised: "" });
    const [ratings, setRatings] = useState<Observations>({});
    const [inspect, setInspect] = useState(false);
    const input = { ...blank(), agents: ["Recorded run"], prompt: task, compiled: revision, checks };
    const rubric = checksFor(checks);
    const needsReview = rubric.some((c) => c.kind === "manual");
    const issue =
        !rubric.length || rubric.length > 12 || rubric.some((c) => !c.text || c.text.length > 250)
            ? "Add 1–12 checks of up to 250 characters each."
            : new Set(rubric.map((c) => c.text.toLowerCase())).size !== rubric.length
              ? "Remove duplicate checks."
              : "";
    const ready = Boolean(!issue && task.trim() && answer.raw.trim() && answer.revised.trim());
    const observations = Object.fromEntries(
        sides.map((key) => [
            key,
            {
                ...ratings[key],
                source: "recorded",
                output: answer[key],
            },
        ]),
    ) as Observations;
    const raw = ready ? score(checks, observations.raw) : null;
    const revised = ready ? score(checks, observations.revised) : null;
    const complete = raw !== null && revised !== null;
    const canTransfer = ready && Boolean(revision.trim()) && !validate(input);
    function rate(key: string, o: Observation) {
        setRatings((prev) => ({ ...prev, [key]: o }));
    }
    function reset() {
        setChecks(checks);
        setTask(task);
        setRatings({});
        setInspect(false);
    }
    function transfer() {
        const plan = trials(input);
        if (!canTransfer || plan.length !== 2) return;
        const byTrial: Observations = { [plan[0].id]: observations.raw, [plan[1].id]: observations.revised };
        try {
            location.assign(handOff({ to: "lab", input, observations: byTrial }));
        } catch {
            toast.error(msg("Could not transfer the recorded replies."));
        }
    }
    function save() {
        const report = {
            version: 1,
            task,
            revision,
            checks,
            observations,
            results: sides.map((key) => ({
                key,
                checks: assess(checks, observations[key]),
                percent: score(checks, observations[key]),
            })),
        };
        downloadFile(JSON.stringify(report, null, 2), "compiler-pair-review.json", "application/json");
    }
    return (
        <div className="st-grid">
            <section className="st-card">
                <div className="st-card-head">
                    <h2>
                        <FileText />
                        {msg("Recorded replies")}
                    </h2>
                    <span className="st-muted">{msg("Browser only")}</span>
                </div>
                <div className="st-stack">
                    <label className="st-field">
                        {msg("Original task")}
                        <textarea
                            rows={3}
                            maxLength={20000}
                            value={task}
                            onChange={(e) => {
                                reset();
                                setTask(e.target.value);
                            }}
                            placeholder={msg("What should both replies accomplish?")}
                        />
                    </label>
                    {sides.map((side) => (
                        <label className="st-field" key={side}>
                            {msg(names[side])} {msg("reply")}
                            <textarea
                                rows={5}
                                maxLength={24000}
                                value={answer[side]}
                                placeholder={
                                    side === "raw"
                                        ? msg("Paste the answer to the original prompt…")
                                        : msg("Paste the answer to the revised prompt…")
                                }
                                onChange={(e) => {
                                    reset();
                                    setAnswer({ ...answer, [side]: e.target.value });
                                }}
                            />
                        </label>
                    ))}
                    <details className="st-details">
                        <summary>{msg("Include revised prompt for Agent Lab")}</summary>
                        <label className="st-field">
                            {msg("Revised prompt")}
                            <textarea
                                rows={4}
                                maxLength={20000}
                                value={revision}
                                onChange={(e) => {
                                    setRevision(e.target.value);
                                    reset();
                                }}
                            />
                        </label>
                        <p className="st-muted">{msg("Optional. Needed to replay the comparison.")}</p>
                    </details>
                    {revision.trim() && (
                        <button className="st-btn" disabled={!canTransfer} onClick={transfer}>
                            {msg("Open recorded trials in Agent Lab")} <ArrowRight />
                        </button>
                    )}
                </div>
            </section>
            <section className="st-card">
                <div className="st-card-head">
                    <h2>
                        <ClipboardCheck />
                        {msg("Acceptance checks")}
                    </h2>
                    <span className="st-count">{rubric.length} / 12</span>
                </div>
                <div className="st-stack">
                    <label className="st-field">
                        {msg("One check per line")}
                        <textarea
                            aria-label={msg("One check per line")}
                            rows={5}
                            maxLength={3200}
                            value={checks}
                            onChange={(e) => {
                                reset();
                                setChecks(e.target.value);
                            }}
                        />
                    </label>
                    <p className="st-muted">
                        {msg(
                            "Use ? for a human judgment, ! to exclude text, or a plain phrase to require it. Changing either reply or the checks clears manual decisions.",
                        )}
                    </p>
                    {issue && <p role="alert">{msg(issue)}</p>}
                    {ready && (
                        <div className="st-flex st-between">
                            <BlindReview input={input} data={observations} record={rate} />
                            <button className="st-btn" onClick={() => setInspect(!inspect)}>
                                {inspect ? msg("Hide details") : msg("Review by name")}
                            </button>
                        </div>
                    )}
                    {complete ? (
                        <>
                            <div className="st-flex st-between">
                                <h3>{msg("Checks met")}</h3>
                                <strong>
                                    {raw === revised
                                        ? msg("Tie")
                                        : msg("{gain} pp", {
                                              gain:
                                                  (revised > raw ? "+" : "") +
                                                  Number((revised - raw).toFixed(1)),
                                          })}
                                </strong>
                            </div>
                            <div className="opt-bars">
                                {[raw, revised].map((n, i) => (
                                    <div key={i}>
                                        <div className="st-flex st-between">
                                            <strong>{msg(names[sides[i]])}</strong>
                                            <span className="st-count">
                                                {
                                                    assess(checks, observations[sides[i]]).filter(
                                                        (c) => c.pass,
                                                    ).length
                                                }
                                                /{rubric.length} · {Number(n.toFixed(1))}%
                                            </span>
                                        </div>
                                        <span className="lab-track">
                                            <i className={`agent-${1 - i}`} style={{ width: n + "%" }} />
                                        </span>
                                    </div>
                                ))}
                            </div>
                            <p className="st-muted">
                                {msg(
                                    "One pair · equal weight per check. Literal matches verify text presence only. Repeat under the same settings to assess consistency.",
                                )}
                            </p>
                            <button className="st-btn" onClick={save}>
                                <Download />
                                {msg("Save replies and checks")}
                            </button>
                        </>
                    ) : (
                        <p>
                            {!ready
                                ? msg("Enter the original task and both replies to begin.")
                                : needsReview
                                  ? msg(
                                        "Finish all manual checks for both replies to see the difference. Blind review shuffles the order and hides the source.",
                                    )
                                  : msg("Waiting for results.")}
                        </p>
                    )}
                    {inspect &&
                        ready &&
                        sides.map((side) => (
                            <div key={side} className="st-stack">
                                <h3>{msg(names[side])}</h3>
                                <pre>{answer[side]}</pre>
                                <Checks
                                    checks={checks}
                                    observation={observations[side]}
                                    rate={(o) => rate(side, o)}
                                />
                            </div>
                        ))}
                </div>
            </section>
        </div>
    );
}
