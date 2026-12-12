import type { Observation } from "./experiment";

// Only accept a completed CLI response, never a private session database.
// Codex event definitions: github.com/openai/codex/tree/main/sdk/typescript/src
// Claude result: github.com/anthropics/claude-agent-sdk-python/blob/main/src/claude_agent_sdk/types.py
export function runFormat(target: string) {
    if (/^codex\b/i.test(target.trim())) return "Codex";
    if (/^claude(?: code)?\b/i.test(target.trim())) return "Claude Code";
    return null;
}

type Row = Record<string, unknown>;
function row(value: unknown): Row {
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw Error("Expected a CLI result object.");
    return value as Row;
}
function output(value: unknown) {
    if (typeof value !== "string" || !value.trim() || value.length > 24_000)
        throw Error("Choose a final text response up to 24,000 characters.");
    return value;
}
function metric(value: unknown, decimal = false) {
    if (value == null) return null;
    if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < 0 ||
        value > 1e9 ||
        (!decimal && !Number.isInteger(value))
    )
        throw Error("Invalid usage value.");
    return value;
}

function codex(text: string): Observation {
    let state: "initial" | "running" | "complete" = "initial";
    let reply: unknown;
    let usage: Row = {};
    let threads = 0;
    for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const event = row(JSON.parse(line));
        if (event.type === "error" || event.type === "turn.failed")
            throw Error("Failed Codex turn. Choose a completed run.");
        if (state === "complete") throw Error("Choose a single Codex turn.");
        if (event.type === "thread.started") {
            if (threads++ || state !== "initial") throw Error("Choose a single Codex session.");
        } else if (event.type === "turn.started") {
            if (state !== "initial") throw Error("Choose a single Codex turn.");
            state = "running";
        } else if (event.type === "item.completed" && state === "running") {
            const item = row(event.item);
            if (item.type === "agent_message" && (item.phase == null || item.phase === "final_answer"))
                reply = item.text;
        } else if (event.type === "turn.completed" && state === "running") {
            usage = row(event.usage ?? {});
            state = "complete";
        } else if (!["item.started", "item.updated"].includes(String(event.type)) || state !== "running") {
            throw Error("Choose Codex exec JSONL for one turn.");
        }
    }
    if (state !== "complete") throw Error("No complete Codex turn found.");
    // Codex reports total input. Cached tokens are a subset of that count.
    return {
        source: "recorded",
        output: output(reply),
        inputTokens: metric(usage.input_tokens),
        outputTokens: metric(usage.output_tokens),
    };
}

function claude(text: string): Observation {
    const result = row(JSON.parse(text));
    if (
        result.type !== "result" ||
        result.subtype !== "success" ||
        result.is_error !== false ||
        (result.terminal_reason != null && result.terminal_reason !== "completed") ||
        (result.stop_reason != null && !["end_turn", "stop_sequence"].includes(String(result.stop_reason)))
    ) {
        throw Error("Choose one successful Claude Code JSON result.");
    }
    const usage = row(result.usage ?? {});
    const plain = metric(usage.input_tokens);
    const read = metric(usage.cache_read_input_tokens) ?? 0;
    const created = metric(usage.cache_creation_input_tokens) ?? 0;
    // Claude reports cached input separately. Keep the input total unknown
    // when the ordinary input count is absent.
    return {
        source: "recorded",
        output: output(result.result),
        inputTokens: plain == null ? null : metric(plain + read + created),
        outputTokens: metric(usage.output_tokens),
        cost: metric(result.total_cost_usd, true),
        ms: metric(result.duration_ms),
    };
}

export function parseRunFile(target: string, text: string): Observation {
    try {
        const format = runFormat(target);
        if (format === "Codex") return codex(text);
        if (format === "Claude Code") return claude(text);
        throw Error("Choose a supported target.");
    } catch (error) {
        // Parser messages can contain portions of a raw log. Never echo those.
        if (error instanceof SyntaxError)
            throw Error("Invalid run file. Use Codex JSONL or Claude Code JSON.");
        throw error;
    }
}
