"use client";

import { useState } from "react";
import { ListChecks } from "lucide-react";
import { apiJson, buildGeneratorApiHeaders } from "@/config";
import { PROFILES, type DraftKind } from "@/lib/authoring";

type Selection = { description: string; kind: DraftKind; language: string; profile: string };
type Decision = { language: "tr" | "en"; profile: string; signals: string[]; deliverable: string };

export default function WorkflowPreview({ description, kind, language, profile }: Selection) {
    // Preview only sends these fields, once requested. No model, references, attachments or draft history.
    const body = JSON.stringify({ description, kind, language, profile });
    const [result, setResult] = useState<{ body: string; decision?: Decision; error?: string }>();
    const [loading, setLoading] = useState(false);
    if (!description) return null;
    const current = result?.body === body ? result : undefined;
    const plan = current?.decision;
    async function check() {
        if (loading) return;
        if (plan) {
            setResult(undefined);
            return;
        }
        setLoading(true);
        try {
            const decision = await apiJson<Decision>("/authoring/preview", {
                method: "POST",
                headers: buildGeneratorApiHeaders({ "Content-Type": "application/json" }),
                body,
            });
            if (
                !decision?.deliverable ||
                !Array.isArray(decision.signals) ||
                !Object.hasOwn(PROFILES, decision.profile)
            )
                throw Error("Check unavailable. Select a workflow above.");
            setResult({ decision, body });
        } catch (e) {
            setResult({ error: e instanceof Error ? e.message : "Workflow unavailable.", body });
        } finally {
            setLoading(false);
        }
    }
    return (
        <div>
            <div className="st-flex st-between">
                <button
                    type="button"
                    className="st-btn small"
                    aria-expanded={!!plan}
                    disabled={loading}
                    onClick={check}
                >
                    <ListChecks />
                    {loading ? "Checking…" : plan ? "Hide preview" : "Preview workflow"}
                </button>
                <span className="st-muted">Task only · Server rules</span>
            </div>
            {current?.error && <p role="alert">{current.error}</p>}
            {plan && (
                <div className="st-callout gen-verdict" role="status">
                    <strong>
                        {PROFILES[plan.profile]} · {plan.language === "tr" ? "Türkçe" : "English"}
                    </strong>
                    <p>{plan.deliverable}</p>
                    <p className="st-muted">
                        {profile !== "auto"
                            ? "Selected manually."
                            : plan.signals.length
                              ? `Matched “${plan.signals.join(", ")}”. Change Workflow above if needed.`
                              : "No specific match. Select a workflow above to specialize this draft."}
                    </p>
                </div>
            )}
        </div>
    );
}
