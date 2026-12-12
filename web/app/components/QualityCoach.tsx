"use client";

import { useMessages } from "@/lib/i18n/Language";
import { useState } from "react";
import { ChartNoAxesColumn } from "lucide-react";
import { apiJson } from "@/config";
import { showError } from "../lib/showError";
import GeneratorErrorState from "./GeneratorErrorState";

type ValidationResponse = {
    score: number;
    category_scores: Record<string, number>;
    strengths: string[];
    weaknesses: string[];
    suggestions: string[];
    summary: string;
};

type QualityCoachProps = {
    prompt: string;
    allowModel?: boolean;
    model?: string;
};

const SCORE_LABELS: Record<string, { title: string; help: string }> = {
    clarity: {
        title: "Clarity",
        help: "Is the prompt easy to understand? Short, clear sentences score higher.",
    },
    specificity: {
        title: "Specificity",
        help: "Does it spell out what you want? Vague asks score lower.",
    },
    completeness: {
        title: "Completeness",
        help: "Did you include everything the AI needs (inputs, format, constraints)?",
    },
    consistency: {
        title: "Consistency",
        help: "Do the instructions agree with each other (no conflicting rules)?",
    },
};

function prettyLabel(key: string): string {
    return SCORE_LABELS[key]?.title ?? key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function labelHelp(key: string): string {
    return SCORE_LABELS[key]?.help ?? "";
}

export default function QualityCoach({ prompt, model, allowModel = false }: QualityCoachProps) {
    const msg = useMessages();
    const [analyzing, setAnalyzing] = useState(false);
    const [report, setReport] = useState<ValidationResponse | null>(null);
    const [error, setError] = useState<unknown>(null);

    const handleAnalyze = async () => {
        if (!prompt.trim()) return;
        setAnalyzing(true);
        setError(null);
        try {
            const data = await apiJson<ValidationResponse>("/validate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    text: prompt,
                    offline_only: !allowModel,
                    model: allowModel ? model : undefined,
                }),
            });
            setReport(data);
        } catch (e) {
            showError(e);
            setError(e);
        } finally {
            setAnalyzing(false);
        }
    };

    return (
        <div className="pc-quality st-stack">
            <div className="st-flex st-between">
                <h3>
                    <ChartNoAxesColumn />
                    {msg("Quality Coach")}
                    {report && <span className="st-count">{report.score}/100</span>}
                </h3>
                {!error && (
                    <button
                        type="button"
                        className="st-btn small"
                        onClick={handleAnalyze}
                        aria-label={msg("Run quality analysis")}
                        disabled={analyzing || !prompt.trim()}
                        aria-busy={analyzing}
                    >
                        {analyzing ? msg("Analyzing…") : msg("Run analysis")}
                    </button>
                )}
            </div>
            <p className="st-muted">
                {allowModel
                    ? msg(
                          "Analysis can send your current prompt to the configured model. Provider charges may apply.",
                      )
                    : msg("Server rules check the current prompt without a model call.")}{" "}
                {msg("Context and skills are excluded.")}
            </p>
            {error ? (
                <GeneratorErrorState
                    error={error}
                    onRetry={() => void handleAnalyze()}
                    title={msg("Quality analysis failed")}
                    retryLabel={msg("Retry analysis")}
                    reassurance={msg("Your prompt is unchanged. Retry when the connection is available.")}
                />
            ) : report ? (
                <div className="st-stack animate-fade-in">
                    <div className="opt-bars">
                        {Object.entries(report.category_scores).map(([cat, score]) => (
                            <div key={cat}>
                                <div className="st-flex st-between">
                                    <strong>{msg(prettyLabel(cat))}</strong>
                                    <span className="st-count">{Math.round(score)}/100</span>
                                </div>
                                <div className="lab-track" aria-hidden="true">
                                    <i
                                        className="agent-0"
                                        style={{ width: Math.max(0, Math.min(100, score)) + "%" }}
                                    />
                                </div>
                                {labelHelp(cat) && <p className="st-muted">{msg(labelHelp(cat))}</p>}
                            </div>
                        ))}
                    </div>
                    {report.weaknesses.length === 0 ? (
                        <p>{msg("No issues flagged by these checks.")}</p>
                    ) : (
                        <>
                            <h3>{msg("Suggested changes")}</h3>
                            {report.weaknesses.map((weakness, i) => (
                                <div key={i}>
                                    <strong>{weakness}</strong>
                                    {report.suggestions[i] && <p>{report.suggestions[i]}</p>}
                                </div>
                            ))}
                        </>
                    )}
                </div>
            ) : (
                <p>
                    {msg(
                        "Check clarity, specificity, completeness and consistency. Use Agent Lab to test how well the prompt works on a real task.",
                    )}
                </p>
            )}
        </div>
    );
}
