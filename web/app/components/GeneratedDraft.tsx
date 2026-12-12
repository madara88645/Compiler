"use client";

import { useMessages } from "@/lib/i18n/Language";
import { formatUsd } from "@/lib/money";
import { useState } from "react";
import { ArrowRight, Download, FileText, FolderDown } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { toast } from "sonner";
import {
    experimentFor,
    HOSTS,
    nativeFiles,
    PROFILES,
    type Draft,
    type Host,
    type Probe,
} from "@/lib/authoring";
import type { ActivationSet } from "@/lib/activation";
import ActivationTests from "./ActivationTests";
import { handOff } from "@/lib/lab/records";
import { tokens } from "@/lib/lab/experiment";
import { buildPackZip } from "../lib/packZip";
import { downloadFile } from "../lib/downloadFile";
import AgentExport from "../agent-generator/components/ExportPanel";
import SkillExport from "../skills-generator/components/ExportPanel";
import { Copy } from "./Studio";

const tabs = ["Instructions", "Install files", "Activation tests"] as const;
export default function GeneratedDraft({
    draft,
    activationSet,
    updateActivation,
}: {
    draft: Draft;
    activationSet?: ActivationSet;
    updateActivation: (s: ActivationSet) => void;
}) {
    const msg = useMessages();
    const [tab, setTab] = useState<(typeof tabs)[number]>("Instructions");
    const [host, setHost] = useState<Host>("codex");
    const { report: r, content, kind, team } = draft;
    function openLab(probe?: Probe, inline = false, target?: Host) {
        try {
            const input = experimentFor(draft, probe?.query, probe?.activate, inline, probe?.check);
            if (target) input.agents = [HOSTS[target]];
            window.location.assign(handOff({ to: "lab", input }));
        } catch (e) {
            toast.error(msg(e instanceof Error ? e.message : "Could not transfer this experiment."));
        }
    }

    const codeStatus = !draft.requested ? "" : draft.present ? "With Example Code" : "Example Code Missing";
    let files: ReturnType<typeof nativeFiles> = [];
    try {
        files = nativeFiles(draft, host);
    } catch {
        /* Untrusted paths must never reach a ZIP. */
    }
    const agent = kind === "agent";
    return (
        <div className="st-stack gen-result">
            {r && (
                <>
                    <div className="gen-meta">
                        <strong>{r.name}</strong>
                        <span>
                            {msg(PROFILES[r.profile])} · {r.language.toUpperCase()} ·{" "}
                            {r.model || msg("Server rules")}
                        </span>
                        {r.usage?.prompt_tokens != null && r.usage.completion_tokens != null && (
                            <span>
                                {msg("Measured ·")} {r.usage.prompt_tokens} {msg("in /")}{" "}
                                {r.usage.completion_tokens} {msg("out")}
                                {typeof r.usage.cost === "number" ? " · " + formatUsd(r.usage.cost) : ""}
                            </span>
                        )}
                        {r.signals.length > 0 && (
                            <span>
                                {msg("Matched “")}
                                {r.signals.join(", ")}”
                            </span>
                        )}
                        {r.references > 0 && (
                            <span>
                                {r.references} {msg("reference excerpts included")}
                            </span>
                        )}
                    </div>
                    <div className="lab-tabs gen-tabs">
                        {tabs.map((t) => (
                            <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
                                {msg(t)}
                            </button>
                        ))}
                    </div>
                </>
            )}
            {tab === "Instructions" && (
                <>
                    {r?.notes.map((n) => (
                        <p className="st-muted" key={n}>
                            {n}
                        </p>
                    ))}
                    {draft.warning && <p role="alert">{msg(draft.warning)}</p>}
                    <div className="st-flex st-between">
                        <span className="st-count">
                            ~{tokens(content)} {msg("tokens")} {codeStatus && <span>{msg(codeStatus)}</span>}
                        </span>
                        <div className="st-flex">
                            <Copy text={content} label={msg("Copy Markdown")} />
                            <button
                                className="st-btn quiet"
                                aria-label={msg("Download Markdown")}
                                title={msg("Download Markdown")}
                                onClick={() =>
                                    downloadFile(content, (r?.name || kind) + ".md", "text/markdown")
                                }
                            >
                                <Download />
                            </button>
                        </div>
                    </div>
                    <article className="gen-markdown">
                        <ReactMarkdown
                            skipHtml
                            components={{ img: () => null, a: ({ children }) => <span>{children}</span> }}
                        >
                            {content}
                        </ReactMarkdown>
                    </article>
                    {r && (
                        <div className="st-flex st-between">
                            <button className="st-btn" onClick={() => setTab("Install files")}>
                                <FolderDown />
                                {msg("Install files")}
                            </button>
                            {agent && (
                                <button className="st-btn" onClick={() => openLab(undefined, true)}>
                                    {msg("Test as prompt")}
                                </button>
                            )}
                            <button
                                className="st-btn primary"
                                disabled={!files.length}
                                onClick={() => openLab()}
                            >
                                {msg("Compare in Agent Lab")} <ArrowRight />
                            </button>
                        </div>
                    )}
                    {r && (
                        <p className="st-muted">
                            {agent
                                ? msg(
                                      "Compare the same task with and without the native agent files. Record delegation from your host trace. Test as prompt puts the instructions directly into the request.",
                                  )
                                : msg(
                                      "Compare the same task with and without this SKILL.md in Codex and Claude Code. Rate the evidence after each run.",
                                  )}
                        </p>
                    )}
                </>
            )}
            {r && tab !== "Instructions" && (
                <>
                    <div className="st-switch gen-host">
                        {(Object.keys(HOSTS) as Host[]).map((h) => (
                            <button key={h} onClick={() => setHost(h)} aria-pressed={host === h}>
                                {HOSTS[h]}
                            </button>
                        ))}
                    </div>
                    {tab === "Install files" ? (
                        <>
                            {files.length > 0 ? (
                                <>
                                    <p>
                                        {agent && host === "codex"
                                            ? msg(
                                                  "Codex inherits the parent session’s sandbox and approvals. Set those in the host before running.",
                                              )
                                            : agent
                                              ? msg(
                                                    r.edit
                                                        ? "The tool list allows inspection and scoped edits by the owner."
                                                        : "The tool list allows inspection only.",
                                                )
                                              : msg(
                                                    "Install this folder in a clean project. Confirm that the host discovers it. The skill cannot enforce permissions.",
                                                )}
                                    </p>
                                    {files.map((f) => (
                                        <div className="gen-file" key={f.path}>
                                            <div className="st-flex st-between">
                                                <code>
                                                    <FileText size={15} />
                                                    {f.path}
                                                </code>
                                                <Copy text={f.content} />
                                            </div>
                                            <pre>{f.content}</pre>
                                        </div>
                                    ))}
                                    <p className="st-muted">
                                        {msg(
                                            "Review every file before adding the hidden folder to the project root. Keep any existing configuration intact.",
                                        )}
                                    </p>
                                    <button
                                        className="st-btn primary"
                                        onClick={() =>
                                            downloadFile(buildPackZip(files), `${r.name}-${host}.zip`)
                                        }
                                    >
                                        <Download /> {msg("Download")} {HOSTS[host]} {msg("files")}
                                    </button>
                                </>
                            ) : (
                                <p role="alert">
                                    {msg(
                                        "No valid install files available. Review the Markdown before generating again.",
                                    )}
                                </p>
                            )}
                        </>
                    ) : files.length ? (
                        <ActivationTests
                            draft={draft}
                            host={host}
                            state={activationSet ?? { probes: r.probes, decisions: {} }}
                            update={updateActivation}
                            openLab={(probe) => openLab(probe, false, host)}
                        />
                    ) : (
                        <p role="alert">{msg("Correct the draft before testing native activation.")}</p>
                    )}
                </>
            )}
            {((tab === "Install files" && files.length > 0) || !r) && (
                <details className="st-details">
                    <summary>{msg("Additional export formats")}</summary>
                    {agent ? (
                        <AgentExport systemPrompt={content} isMultiAgent={team} />
                    ) : (
                        <SkillExport skillDefinition={content} />
                    )}
                </details>
            )}
        </div>
    );
}
