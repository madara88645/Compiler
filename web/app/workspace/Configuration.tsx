"use client";

import { useMessages } from "@/lib/i18n/Language";
import { useState } from "react";
import { Archive, Download, FolderSearch, ScanLine } from "lucide-react";
import { toast } from "sonner";
import { TARGETS, documents, scriptCheck } from "@/lib/lab/contracts";
import type { Workspace } from "@/lib/lab/records";
import { buildPackZip } from "../lib/packZip";
import { downloadFile } from "../lib/downloadFile";
import { Copy } from "../components/Studio";
import { isInstructionReview, type InstructionReview } from "../agentic-coding/instructions/types";
import { LoadText } from "../lab/Setup";
import DiffViewer from "../components/DiffViewer";

export default function Configuration({ workspace: w }: { workspace: Workspace }) {
    const msg = useMessages();
    const [selected, setSelected] = useState(["Codex", "Claude Code"]);
    const [preview, setPreview] = useState("");
    const [manifest, setManifest] = useState("");
    const [manifestDir, setManifestDir] = useState("");
    const [existing, setExisting] = useState<Record<string, string>>({});
    const [report, setReport] = useState<{ id: string; value: InstructionReview }>();
    const [busy, setBusy] = useState(false);
    const files = documents(w, selected);
    const current = files.find((f) => f.path === preview) ?? files[0];
    const previous = existing[current.path] ?? "";
    const matches =
        previous.trim().replaceAll("\r\n", "\n") === current.content.trim().replaceAll("\r\n", "\n");
    const id = JSON.stringify(files);
    const ready = !!w.contract.goal.trim() && selected.length > 0;
    const results = report?.id === id ? report.value : null;
    let scripts: ReturnType<typeof scriptCheck> = [];
    let scriptError = "";
    if (manifest.trim()) {
        try {
            scripts = scriptCheck(
                w.context + "\n" + w.skill + "\n" + w.contract.criteria,
                manifest,
                manifestDir,
            );
        } catch {
            scriptError = "Provide a valid package.json with a scripts object.";
        }
    }
    async function inspect() {
        setBusy(true);
        try {
            const response = await fetch("/instruction-review/analyze", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    files: files.filter((f) => f.path.endsWith(".md") || f.path.endsWith(".mdc")),
                }),
            });
            const value = await response.json();
            if (!response.ok || !isInstructionReview(value)) throw Error();
            setReport({ id, value });
        } catch {
            toast.error(msg("Could not inspect instructions. Try fewer targets or shorter inputs."));
        } finally {
            setBusy(false);
        }
    }
    return (
        <section className="st-card">
            <div className="st-card-head">
                <h2>
                    <Archive />
                    {msg("Agent configuration")}
                </h2>
                <span className="st-chip purple">{msg("Preview")}</span>
            </div>
            <div className="st-stack">
                <p>
                    {msg(
                        "Build project instructions from the task, context and skill. Private notes stay out of the pack.",
                    )}
                </p>
                <div className="wk-fields">
                    {TARGETS.map(({ name }) => (
                        <label className="st-check" key={name}>
                            <input
                                type="checkbox"
                                checked={selected.includes(name)}
                                onChange={(e) =>
                                    setSelected(
                                        e.target.checked
                                            ? [...selected, name]
                                            : selected.filter((s) => s !== name),
                                    )
                                }
                            />
                            {name}
                        </label>
                    ))}
                </div>
                <div className="st-flex st-between">
                    <select
                        title={current.path}
                        aria-label={msg("Preview file")}
                        value={current.path}
                        onChange={(e) => setPreview(e.target.value)}
                    >
                        {files.map((f) => (
                            <option key={f.path} value={f.path}>
                                {f.path}
                            </option>
                        ))}
                    </select>
                    <Copy text={current.content} />
                </div>
                <pre>{current.content}</pre>
                <details className="st-details">
                    <summary>{msg("Compare with an existing file")}</summary>
                    <div className="st-stack">
                        <p>
                            {msg("Compare the current")} {current.path}{" "}
                            {msg("locally. Review removed instructions before merging.")}
                        </p>
                        <LoadText
                            onLoad={(value) => setExisting((old) => ({ ...old, [current.path]: value }))}
                        />
                        <textarea
                            aria-label={msg("Existing instructions")}
                            rows={4}
                            maxLength={20000}
                            value={previous}
                            onChange={(e) => setExisting({ ...existing, [current.path]: e.target.value })}
                            placeholder={msg("Paste existing file contents…")}
                        />
                        {previous.trim() &&
                            (matches ? (
                                <span className="st-chip">{msg("Matches current file")}</span>
                            ) : (
                                <div className="wk-diff">
                                    <DiffViewer oldText={previous} newText={current.content} />
                                </div>
                            ))}
                    </div>
                </details>
                <details className="st-details">
                    <summary>
                        <FolderSearch />
                        {msg("Check commands against package.json")}
                    </summary>
                    <div className="st-stack">
                        <p>
                            {msg(
                                "Check script names in your context, skill and criteria. Commands without a folder are checked against the selected manifest. Use a same-line",
                            )}{" "}
                            <code>cd web &amp;&amp; npm run test</code> {msg("or")}{" "}
                            <code>npm --prefix web run test</code>{" "}
                            {msg("to specify a folder. No commands run.")}
                        </p>
                        <label className="st-field">
                            {msg("Folder containing package.json")}
                            <input
                                value={manifestDir}
                                onChange={(e) => setManifestDir(e.target.value)}
                                placeholder={msg("Repository root, or enter web")}
                                maxLength={200}
                            />
                        </label>
                        <LoadText onLoad={setManifest} />
                        <textarea
                            aria-label={msg("Package manifest")}
                            rows={4}
                            maxLength={20000}
                            value={manifest}
                            placeholder={msg('{"scripts":{"test":"vitest run"}}')}
                            onChange={(e) => setManifest(e.target.value)}
                        />
                        {scriptError ? (
                            <p role="alert">{scriptError}</p>
                        ) : !scripts.length ? (
                            <p>{msg("No matching command references to check.")}</p>
                        ) : (
                            scripts.map((s) => (
                                <div className="st-flex st-between" key={JSON.stringify([s.folder, s.name])}>
                                    <code>
                                        {s.folder && s.folder + " · "}
                                        {s.name}
                                    </code>
                                    <span className={"st-chip " + (s.found ? "" : "gold")}>
                                        {s.found == null
                                            ? msg("Verify folder")
                                            : s.found
                                              ? msg("Listed")
                                              : msg("Missing in this manifest")}
                                    </span>
                                </div>
                            ))
                        )}
                    </div>
                </details>
                {results && (
                    <div className="st-callout">
                        <strong>
                            {results.findings.length} {msg("instruction findings")}
                        </strong>
                        {results.findings.slice(0, 10).map((f, i) => (
                            <p key={i}>
                                {f.path} · {f.line} — {f.message}
                            </p>
                        ))}
                        {!!results.findings.length && (
                            <button
                                className="st-btn quiet"
                                onClick={() =>
                                    downloadFile(
                                        JSON.stringify(results, null, 2),
                                        "instruction-review.json",
                                        "application/json",
                                    )
                                }
                            >
                                {msg("Download report")}
                            </button>
                        )}
                    </div>
                )}
                <div className="st-flex st-between">
                    <button className="st-btn" onClick={inspect} disabled={!ready || busy}>
                        <ScanLine />
                        {busy ? msg("Checking…") : msg("Check instructions")}
                    </button>
                    <button
                        className="st-btn primary"
                        disabled={!ready}
                        onClick={() => downloadFile(buildPackZip(files), "compiler-project.zip")}
                    >
                        <Download />
                        {msg("Download ZIP")}
                    </button>
                </div>
                <p className="st-muted">
                    {!ready ? msg("Add a task and select a target.") + " " : ""}
                    {msg(
                        "Check instructions sends the selected documents to the application server for rules-based review. Inspect files before installing. Merge existing instructions manually.",
                    )}
                </p>
            </div>
        </section>
    );
}
