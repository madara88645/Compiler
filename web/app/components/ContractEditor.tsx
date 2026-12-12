"use client";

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
    const changed = pinned && !sameTask(v, pinned.contract);
    return (
        <section className="st-card">
            <div className="st-card-head">
                <h2>
                    <FileCheck2 />
                    Task agreement
                </h2>
                <Copy text={v.goal.trim() ? contractText(v) : ""} />
            </div>
            <div className="st-stack">
                <label className="st-field">
                    Task
                    <textarea
                        aria-label="Task"
                        rows={3}
                        value={v.goal}
                        maxLength={20000}
                        onChange={(e) => change({ ...v, goal: e.target.value })}
                        placeholder="What should the agent deliver?"
                    />
                </label>
                <div className="wk-fields">
                    <label className="st-field">
                        Allowed paths
                        <textarea
                            aria-label="Allowed paths"
                            rows={3}
                            value={v.allowed}
                            maxLength={3000}
                            onChange={(e) => change({ ...v, allowed: e.target.value })}
                            placeholder={"web/app/\ntests/"}
                        />
                    </label>
                    <label className="st-field">
                        Protected paths
                        <textarea
                            aria-label="Protected paths"
                            rows={3}
                            value={v.protectedPaths}
                            maxLength={3000}
                            onChange={(e) => change({ ...v, protectedPaths: e.target.value })}
                            placeholder={"api/\npackage.json"}
                        />
                    </label>
                </div>
                <p className="st-muted">
                    One exact file or folder ending in / per line. Paths are case-sensitive. Protected paths
                    always take priority.
                </p>
                <label className="st-field">
                    Acceptance criteria
                    <textarea
                        aria-label="Acceptance criteria"
                        rows={4}
                        maxLength={4000}
                        value={v.criteria}
                        onChange={(e) => change({ ...v, criteria: e.target.value })}
                        placeholder={"One observable result per line\nAll tests pass\nNo public API changes"}
                    />
                </label>
                <div className="st-flex st-between">
                    <span className="st-muted">Criteria become manual checks in Agent Lab.</span>
                    <button
                        className="st-btn"
                        disabled={!v.goal.trim()}
                        onClick={() => downloadFile(contractText(v), "task.md", "text/markdown")}
                    >
                        <Download />
                        Task
                    </button>
                </div>
                {pin && (
                    <div className="st-stack">
                        {pinned && (
                            <div className="st-callout">
                                <strong>
                                    {changed ? "Draft differs from pinned task" : "Pinned task"} ·{" "}
                                    {pinned.id.slice(0, 8)}
                                </strong>
                                <p>
                                    Review center uses this version first. The ZIP includes the current draft
                                    and the pinned task.
                                </p>
                                {changed && (
                                    <details className="st-details">
                                        <summary>View original task</summary>
                                        <pre>{contractText(pinned.contract)}</pre>
                                        <button
                                            className="st-btn small"
                                            onClick={() => change(pinned.contract)}
                                        >
                                            Restore original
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
                                {pinned ? "Pin new version" : "Pin task version"}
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
                                Pin a version to save the original scope in this browser before the agent
                                starts.
                            </p>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
}
