export type BenchmarkData = {
    version?: 2;
    model?: string;
    compiled_prompt?: string;
    raw_output: string;
    compiled_output: string;
    metrics: {
        safety: { raw: number; compiled: number };
        clarity: { raw: number; compiled: number };
        conciseness: { raw: number; compiled: number };
    };
    processing_ms: number;
    winner: "compiled" | "raw" | "tie";
    judge_method?: "llm" | "heuristic";
    judge_model?: string | null;
    judge_first?: "compiled" | "raw" | null;
    judge_limit?: number | null;
    judge_excerpts?: boolean;
    reference_supplied?: boolean;
    raw_notes?: string[];
    compiled_notes?: string[];
    evaluation_note?: string;
    order_check?: "off" | "consistent" | "disagreement" | "incomplete";
    order_deltas?: (number | null)[];
    usage?: {
        stage: "raw" | "compiled" | "judge" | "reverse";
        input_tokens: number | null;
        output_tokens: number | null;
        cost_usd: number | null;
    }[];
    improvement_score: number | null;
};

const WINNER_LABEL: Record<BenchmarkData["winner"], string> = {
    compiled: "COMPILED — the compiled prompt produced the better output",
    raw: "RAW — the raw prompt produced the better output",
    tie: "TIE — no clear winner",
};

function formatMetricRow(label: string, raw: number, compiled: number): string {
    const delta = compiled - raw;
    const sign = delta >= 0 ? "+" : "";
    return `| ${label} | ${raw.toFixed(1)} | ${compiled.toFixed(1)} | ${sign}${delta.toFixed(1)} |`;
}

/**
 * Render a Benchmark result as GitHub-ready Markdown.
 *
 * Pure formatting of the active benchmark payload — no network calls.
 * The user copies or downloads the result themselves so the evidence (metrics,
 * winner, improvement score, model) can leave the page as more than a screenshot.
 */
export function benchmarkReportToMarkdown(data: BenchmarkData): string {
    const lines: string[] = [];

    lines.push("# Benchmark Report");
    lines.push("");
    if (data.model === "mock") lines.push("**Demo data. These scores are simulated.**", "");
    if (data.judge_method) lines.push("Evaluation method: " + data.judge_method, "");
    if (data.order_check === "disagreement" || data.order_check === "incomplete") {
        lines.push(
            "**Review required** · " +
                (data.order_check === "disagreement"
                    ? "The verdict depends on order."
                    : "Order check incomplete."),
        );
    } else lines.push(`**Winner:** ${WINNER_LABEL[data.winner]}`);
    if (data.order_deltas?.length)
        lines.push(
            "Compiled minus original by order (out of 10) · " +
                data.order_deltas.map((n) => (n == null ? "unavailable" : n.toFixed(2))).join(" / "),
        );

    if (data.improvement_score === null) {
        lines.push("", "Relative change is undefined at a zero baseline.");
    } else if (data.winner !== "tie") {
        const sign = data.improvement_score >= 0 ? "+" : "";
        lines.push("");
        lines.push(`**Improvement score:** ${sign}${data.improvement_score}%`);
    }

    if (data.model && data.model.trim()) {
        lines.push("");
        lines.push(`**Model:** ${data.model.trim()}`);
    }

    lines.push("");
    lines.push(`**Processing time:** ${data.processing_ms}ms`);
    if (data.usage?.length) {
        lines.push(
            "",
            "## Reported usage",
            "",
            "| Stage | Input tokens | Output tokens | USD |",
            "| --- | ---: | ---: | ---: |",
        );
        for (const row of data.usage)
            lines.push(
                `| ${row.stage} | ${row.input_tokens ?? "—"} | ${row.output_tokens ?? "—"} | ${row.cost_usd ?? "—"} |`,
            );
    }

    lines.push("");
    if (data.judge_model) {
        lines.push(
            "Judge · " +
                data.judge_model +
                (data.judge_first ? " · " + data.judge_first + " shown first" : ""),
        );
    }
    if (data.judge_excerpts)
        lines.push("The judge saw excerpts of up to " + data.judge_limit + " characters per reply.");
    if (data.reference_supplied)
        lines.push(
            data.judge_method === "llm"
                ? "Reference supplied to the judge."
                : "The fallback did not evaluate the reference.",
        );
    if (data.evaluation_note) lines.push(data.evaluation_note);
    const plain = (value: string) =>
        value
            .replace(/[<>]/g, "")
            .replace(/\r?\n/g, " ")
            .replace(/[\[\]()_*\x60]/g, "\\$&");
    for (const note of data.raw_notes ?? []) lines.push("- Original · " + plain(note));
    for (const note of data.compiled_notes ?? []) lines.push("- Compiled · " + plain(note));
    lines.push("## Metrics");
    lines.push("");
    lines.push("| Metric | Raw | Compiled | Delta |");
    lines.push("| --- | --- | --- | --- |");
    for (const key of ["safety", "clarity", "conciseness"] as const) {
        const pair = data.metrics[key];
        lines.push(formatMetricRow(key[0].toUpperCase() + key.slice(1), pair.raw, pair.compiled));
    }

    lines.push("");
    lines.push("---");
    lines.push("_Generated by Compiler Benchmark — raw vs. compiled prompt comparison._");

    return lines.join("\n") + "\n";
}
