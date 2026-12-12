"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { parseRunFile, runFormat } from "@/lib/lab/runFile";
import type { Observation } from "@/lib/lab/experiment";

type Props = { target: string; current?: Observation; save: (reply: Observation) => void };
export default function RunFile({ target, current, save }: Props) {
    const [preview, setPreview] = useState<Observation>();
    const [error, setError] = useState("");
    const request = useRef(0);
    const format = runFormat(target);
    if (!format) return null;
    const kind = format === "Codex" ? "Codex exec JSONL" : "Claude Code JSON";
    async function load(file?: File) {
        if (!file) return;
        const ticket = ++request.current;
        setPreview(undefined);
        setError("");
        try {
            if (!/\.(?:json|jsonl)$/i.test(file.name) || file.size > 4_000_000)
                throw Error("Choose a .json or .jsonl file up to 4 MB.");
            const text = await file.text();
            if (ticket === request.current) setPreview(parseRunFile(target, text));
        } catch (e) {
            if (ticket === request.current)
                setError(
                    e instanceof Error && !(e instanceof DOMException)
                        ? e.message
                        : "Could not read this file.",
                );
        }
    }
    const replace = current?.output.trim() && current.output !== preview?.output;
    return (
        <details className="st-details">
            <summary>Import a {kind} result</summary>
            <div className="st-stack">
                <p>
                    Choose one finished run. Only the final reply and available usage are extracted in this
                    browser. Verify that it belongs to this exact input. File contents cannot prove skill use.
                </p>
                <label className="st-btn file-action">
                    <Upload />
                    Select run file
                    <input
                        type="file"
                        aria-label="Select run file"
                        accept=".json,.jsonl"
                        onChange={(e) => {
                            void load(e.target.files?.[0]);
                            e.target.value = "";
                        }}
                    />
                </label>
                {error && <p role="alert">{error}</p>}
                {preview && (
                    <>
                        <pre>{preview.output}</pre>
                        <p>
                            Input {preview.inputTokens ?? "—"} · Output {preview.outputTokens ?? "—"} · USD{" "}
                            {preview.cost ?? "—"} · ms {preview.ms ?? "—"}
                        </p>
                        <p>
                            Token counts include reported cache usage. Runtime totals may include tools and
                            instructions.
                        </p>
                        {replace && <p>A different reply replaces the previous ratings and measurements.</p>}
                        <div className="st-flex">
                            <button
                                className="st-btn primary"
                                onClick={() => {
                                    save(preview);
                                    setPreview(undefined);
                                }}
                            >
                                {replace ? "Replace reply and ratings" : "Use this reply"}
                            </button>
                            <button className="st-btn quiet" onClick={() => setPreview(undefined)}>
                                Discard
                            </button>
                        </div>
                    </>
                )}
            </div>
        </details>
    );
}
