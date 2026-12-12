"use client";

import { useMessages } from "@/lib/i18n/Language";
import { useState } from "react";
import { EyeOff } from "lucide-react";
import { checksFor, type Experiment, type Observation, type Observations } from "@/lib/lab/experiment";
import { Modal } from "../components/Studio";
import { Checks } from "./Checks";

type Props = {
    input: Experiment;
    data: Observations;
    record: (id: string, obs: Observation) => void;
};

// Shuffle once on entry. The review order must not change as scores are recorded.
function shuffled(ids: string[]) {
    const result = ids.slice();
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

export default function BlindReview({ input, data, record }: Props) {
    const msg = useMessages();
    const [order, setOrder] = useState<string[]>([]);
    const [index, setIndex] = useState(0);
    const ready = Object.keys(data).filter((id) => data[id].output.trim());
    if (ready.length < 2 || !checksFor(input.checks).some((c) => c.kind === "manual")) return null;
    const id = order[index];
    const observation = data[id];
    const last = index === order.length - 1;
    const close = () => setOrder([]);
    return (
        <>
            <button
                className="st-btn quiet"
                onClick={() => {
                    setOrder(shuffled(ready));
                    setIndex(0);
                }}
            >
                <EyeOff />
                {msg("Blind review")}
            </button>
            {observation && (
                <Modal title={msg("Blind review")} close={close} blind>
                    <div className="st-stack">
                        <p>
                            {msg(
                                "Responses are shuffled. Agent names, inputs, prices and scores are hidden. A response may still identify its source.",
                            )}
                        </p>
                        <details className="st-details">
                            <summary>{msg("Original task")}</summary>
                            <pre>{[input.prompt, input.boundaries].filter(Boolean).join("\n\n")}</pre>
                        </details>
                        <strong aria-live="polite">
                            {msg("Response")} {index + 1} {msg("of")} {order.length}
                        </strong>
                        <pre key={id}>{observation.output}</pre>
                        <Checks
                            manualOnly
                            checks={input.checks}
                            observation={observation}
                            rate={(next) => record(id, next)}
                        />
                        <p className="st-muted">
                            {msg(
                                "Select a rating again to clear it. Leave unknowns pending. Save the experiment after reviewing.",
                            )}
                        </p>
                        <div className="st-flex st-between">
                            <button className="st-btn" disabled={!index} onClick={() => setIndex(index - 1)}>
                                {msg("Previous response")}
                            </button>
                            <button
                                className="st-btn primary"
                                onClick={() => (last ? close() : setIndex(index + 1))}
                            >
                                {last ? msg("Show results") : msg("Next response")}
                            </button>
                        </div>
                    </div>
                </Modal>
            )}
        </>
    );
}
