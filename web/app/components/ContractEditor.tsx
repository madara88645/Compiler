"use client";

import { useMessages } from "@/lib/i18n/Language";
import { FileCheck2, Download } from "lucide-react";
import { contractText, sameTask, taskJSON } from "@/lib/lab/contracts";
import type { Contract, TaskVersion } from "@/lib/lab/records";
import { Copy } from "./Studio";
import { downloadFile } from "../lib/downloadFile";

export default function ContractEditor({
    value: v,
    change,
    pin,
    pinned,
}: {
    value: Contract;
    change: (v: Contract) => void;
    pin?: () => void;
    pinned?: TaskVersion;
}) {
    const msg = useMessages();
    const changed = pinned && !sameTask(v, pinned.contract);
    return (
        <section className="st-card">
            <div className="st-card-head">
                <h2>
                    <FileCheck2 />
                    {msg("Task agreement")}
                </h2>
                <Copy text={v.goal.trim() ? contractText(v) : ""} />
            </div>
            <div className="st-stack">
                <label className="st-field">
                    {msg("Task")}
                    <textarea
                        aria-label={msg("Task")}
                        rows={3}
                        value={v.goal}
                        maxLength={20000}
                        onChange={(e) => change({ ...v, goal: e.target.value })}
                        placeholder={msg("What should the agent deliver?")}
                    />
                </label>
                <div className="wk-fields">
                    <label className="st-field">
                        {msg("Allowed paths")}
                        <textarea
                            aria-label={msg("Allowed paths")}
                            rows={3}
                            value={v.allowed}
                            maxLength={3000}
                            onChange={(e) => change({ ...v, allowed: e.target.value })}
                            placeholder={msg("web/app/\ntests/")}
                        />
                    </label>
                    <label className="st-field">
                        {msg("Protected paths")}
                        <textarea
                            aria-label={msg("Protected paths")}
                            rows={3}
                            value={v.protectedPaths}
                            maxLength={3000}
                            onChange={(e) => change({ ...v, protectedPaths: e.target.value })}
                            placeholder={msg("api/\npackage.json")}
                        />
                    </label>
                </div>
                <p className="st-muted">
                    {msg(
                        "One exact file or folder ending in / per line. Paths are case-sensitive. Protected paths always take priority.",
                    )}
                </p>
                <label className="st-field">
                    {msg("Acceptance criteria")}
                    <textarea
                        aria-label={msg("Acceptance criteria")}
                        rows={4}
                        maxLength={4000}
                        value={v.criteria}
                        onChange={(e) => change({ ...v, criteria: e.target.value })}
                        placeholder={msg(
                            "One observable result per line\nAll tests pass\nNo public API changes",
                        )}
                    />
                </label>
                <div className="st-flex st-between">
                    <span className="st-muted">{msg("Criteria become manual checks in Agent Lab.")}</span>
                    <button
                        className="st-btn"
                        disabled={!v.goal.trim()}
                        onClick={() => downloadFile(contractText(v), "task.md", "text/markdown")}
                    >
                        <Download />
                        {msg("Task")}
                    </button>
                </div>
                {pin && (
                    <div className="st-stack">
                        {pinned && (
                            <div className="st-callout">
                                <strong>
                                    {changed ? msg("Draft differs from pinned task") : msg("Pinned task")} ·{" "}
                                    {pinned.id.slice(0, 8)}
                                </strong>
                                <p>
                                    {msg(
                                        "Review center uses this version first. The ZIP includes the current draft and the pinned task.",
                                    )}
                                </p>
                                {changed && (
                                    <details className="st-details">
                                        <summary>{msg("View original task")}</summary>
                                        <pre>{contractText(pinned.contract)}</pre>
                                        <button
                                            className="st-btn small"
                                            onClick={() => change(pinned.contract)}
                                        >
                                            {msg("Restore original")}
                                        </button>
                                    </details>
                                )}
                            </div>
                        )}
                        <div className="st-flex st-between">
                            <button
                                className="st-btn"
                                disabled={!v.goal.trim() || (!!pinned && !changed)}
                                onClick={pin}
                            >
                                <FileCheck2 />
                                {pinned ? msg("Pin new version") : msg("Pin task version")}
                            </button>
                            <button
                                className="st-btn quiet"
                                disabled={!v.goal.trim()}
                                onClick={() =>
                                    downloadFile(taskJSON(v, pinned), "task.json", "application/json")
                                }
                            >
                                <Download />
                                JSON
                            </button>
                        </div>
                        {!pinned && (
                            <p className="st-muted">
                                {msg(
                                    "Pin a version to save the original scope in this browser before the agent starts.",
                                )}
                            </p>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
}
