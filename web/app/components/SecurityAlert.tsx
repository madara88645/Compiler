"use client";

import { useMessages } from "@/lib/i18n/Language";
import { Modal } from "./Studio";
import type { SecurityFinding } from "../../lib/api/types";

type Props = {
    findings: SecurityFinding[];
    redactedText: string;
    onProceedRedacted: () => void;
    onCancel: () => void;
};

export default function SecurityAlert({ findings, redactedText, onProceedRedacted, onCancel }: Props) {
    const msg = useMessages();
    const counts = new Map<string, number>();
    for (const finding of findings) {
        const label = finding.type.replaceAll("_", " ");
        counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return (
        <Modal title={msg("Review sensitive input")} close={onCancel}>
            <div className="st-stack">
                <p>
                    {msg(
                        "The compiler stopped before calling a model. Review the detected items and check the entire text for other private information.",
                    )}
                </p>
                <ul>
                    {Array.from(counts, ([label, count]) => (
                        <li key={label}>
                            {label} · {count}
                        </li>
                    ))}
                </ul>
                {redactedText.trim() ? (
                    <>
                        <h3>{msg("Redacted preview")}</h3>
                        <pre>{redactedText}</pre>
                        <p className="st-muted">
                            {msg(
                                "Proceeding replaces the input with this version for compilation and later transfers. Cancel to edit the original locally.",
                            )}
                        </p>
                    </>
                ) : (
                    <p>
                        {msg(
                            "Automatic redaction is unavailable. Remove sensitive information in the editor and try again.",
                        )}
                    </p>
                )}
                <div className="st-flex st-between">
                    <button className="st-btn" onClick={onCancel}>
                        {msg("Cancel")}
                    </button>
                    <button
                        className="st-btn primary"
                        disabled={!redactedText.trim()}
                        onClick={onProceedRedacted}
                    >
                        {msg("Strip Secrets & Proceed")}
                    </button>
                </div>
            </div>
        </Modal>
    );
}
