import { describe, it, expect } from "vitest";
import { parseRunFile, runFormat } from "./runFile";

const event = (type: string, item: object = {}) => JSON.stringify({ type, ...item });
const item = (type: string, text: string, phase?: string) =>
    event("item.completed", { item: { type, text, phase } });
const codex = [
    event("thread.started", { thread_id: "keep local" }),
    event("turn.started"),
    item("agent_message", "intermediate", "commentary"),
    item("reasoning", "private"),
    item("command_execution", "read SKILL.md"),
    item("agent_message", "final response", "final_answer"),
    event("turn.completed", {
        usage: { input_tokens: 100, cached_input_tokens: 80, output_tokens: 20, reasoning_output_tokens: 10 },
    }),
];
const claude = {
    type: "result",
    subtype: "success",
    is_error: false,
    stop_reason: "end_turn",
    session_id: "keep local",
    result: "Done",
    usage: {
        input_tokens: 10,
        cache_read_input_tokens: 40,
        cache_creation_input_tokens: 4,
        output_tokens: 8,
    },
    total_cost_usd: 0.153,
    duration_ms: 872,
};
describe("local recorded agent imports", () => {
    it("extracts one Codex reply without cached double-counting or private events", () => {
        expect(parseRunFile("Codex 1.0", codex.join("\r\n"))).toEqual({
            source: "recorded",
            output: "final response",
            inputTokens: 100,
            outputTokens: 20,
        });
        expect(
            parseRunFile(
                "Codex",
                [event("turn.started"), item("agent_message", "old format"), event("turn.completed")].join(
                    "\n",
                ),
            ),
        ).toEqual({ source: "recorded", output: "old format", inputTokens: null, outputTokens: null });
    });
    it("only accepts complete, single-turn streams", () => {
        for (const events of [
            [...codex, ...codex],
            codex.slice(0, -1),
            [...codex.slice(0, -2), codex.at(-1)],
            [...codex.slice(0, -1), event("turn.failed")],
            [...codex.slice(0, -1), event("turn.completed", { usage: { input_tokens: -1 } })],
        ])
            expect(() => parseRunFile("Codex", events.join("\n"))).toThrow();
    });
    it("keeps measured Claude cost, duration, cached and ordinary input", () => {
        expect(parseRunFile("Claude Code", JSON.stringify(claude))).toEqual({
            source: "recorded",
            output: "Done",
            cost: 0.153,
            ms: 872,
            inputTokens: 54,
            outputTokens: 8,
        });
        const unknown = { ...claude, usage: undefined, total_cost_usd: undefined };
        expect(parseRunFile("Claude Code", JSON.stringify(unknown))).toMatchObject({
            cost: null,
            inputTokens: null,
        });
    });
    it("rejects partial or mismatched results and malformed usage", () => {
        for (const bad of [
            { is_error: true },
            { terminal_reason: "aborted_streaming" },
            { stop_reason: "max_tokens" },
            { result: " " },
            { duration_ms: 0.4 },
            { total_cost_usd: "0.2" },
            { subtype: "error_max_turns" },
        ]) {
            expect(() => parseRunFile("Claude Code", JSON.stringify({ ...claude, ...bad }))).toThrow();
        }
        expect(runFormat("Cursor")).toBeNull();
        expect(() => parseRunFile("Codex", JSON.stringify(claude))).toThrow();
        expect(() => parseRunFile("Claude Code", '{"secret":NOT_VALID}')).toThrow(/^Invalid run file\./);
    });
});
