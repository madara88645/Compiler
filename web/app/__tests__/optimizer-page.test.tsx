import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import OptimizerPage from "../optimizer/page";
import { apiJson } from "@/config";
import { showError } from "../lib/showError";

import { routerModels } from "../components/ConnectedModels";

vi.mock("../components/Studio", async (original) => ({
    ...(await original<typeof import("../components/Studio")>()),
    useServerFeatures: () => ({ enabled: true, compiler: true, models: routerModels }),
}));

vi.mock("@/config", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/config")>();
    return {
        ...actual,
        apiJson: vi.fn(),
    };
});

vi.mock("../lib/showError", () => ({
    showError: vi.fn(),
}));

const routerPushMock = vi.fn();

vi.mock("next/navigation", () => ({
    useRouter: () => ({
        push: routerPushMock,
    }),
}));

vi.mock("../components/InfoButton", () => ({
    default: ({ title }: { title: string }) => <button type="button">{title}</button>,
}));

const apiJsonMock = vi.mocked(apiJson);
const showErrorMock = vi.mocked(showError);

describe("Optimizer page", () => {
    beforeEach(() => {
        apiJsonMock.mockReset();
        showErrorMock.mockReset();
        routerPushMock.mockReset();
        localStorage.clear();
        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: {
                writeText: vi.fn().mockResolvedValue(undefined),
            },
        });
    });

    it("shows OpenRouter cost estimates and a separate English suggestion", async () => {
        apiJsonMock.mockResolvedValueOnce({
            text: "PDF'i ozetle. Junior gelistirici icin uygulama plani yaz.",
            before_chars: 96,
            after_chars: 62,
            before_tokens: 34,
            after_tokens: 21,
            saved_percent: 38.2,
            passes: 1,
            met_max_chars: true,
            met_max_tokens: true,
            met_budget: true,
            changed: true,
            provider: "openrouter",
            model: "openai/gpt-oss-20b",
            source_language: "tr",
            tokenizer_method: "tiktoken:o200k_base:estimated",
            estimated_input_cost_usd: 0.0000017,
            estimated_output_cost_usd: 0.0000011,
            estimated_savings_usd: 0.0000006,
            english_variant: "Summarize PDF. Write implementation plan for junior developer.",
            english_variant_tokens: 13,
            english_variant_cost_usd: 0.0000007,
            warnings: ["Translation can change nuance; review before using."],
            optimizer_call_usage: null,
        });

        render(<OptimizerPage />);
        fireEvent.click(screen.getByRole("button", { name: "AI model" }));

        fireEvent.change(screen.getByLabelText("Original Prompt"), {
            target: { value: "Bu PDF'i ozetle ve junior gelistirici icin uygulama plani yaz." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Optimize & estimate cost/i })[0]);

        expect(await screen.findByText("Original estimate")).toBeTruthy();
        expect(screen.getByText("Optimized estimate")).toBeTruthy();
        expect(screen.getByText("OpenRouter / openai/gpt-oss-20b")).toBeTruthy();
        expect(screen.getByText("TR")).toBeTruthy();
        expect(screen.getByText("38.2%")).toBeTruthy();
        expect(
            screen.getByDisplayValue("Summarize PDF. Write implementation plan for junior developer."),
        ).toBeTruthy();
        expect(screen.getByText("Translation can change nuance; review before using.")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Copy English variant" }));

        await waitFor(() => {
            expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
                "Summarize PDF. Write implementation plan for junior developer.",
            );
        });
    });

    it("hides the English compact suggestion panel for an English source language", async () => {
        apiJsonMock.mockResolvedValueOnce({
            text: "Write clear implementation plan.",
            before_chars: 40,
            after_chars: 32,
            before_tokens: 8,
            after_tokens: 5,
            saved_percent: 37.5,
            passes: 1,
            met_max_chars: true,
            met_max_tokens: true,
            met_budget: true,
            changed: true,
            provider: "openrouter",
            model: "openai/gpt-oss-20b",
            source_language: "en",
            tokenizer_method: "tiktoken:o200k_base:estimated",
            estimated_input_cost_usd: 0.0000004,
            estimated_output_cost_usd: 0.0000003,
            estimated_savings_usd: 0.0000001,
            english_variant: "",
            english_variant_tokens: 0,
            english_variant_cost_usd: 0,
            warnings: [],
            optimizer_call_usage: null,
        });

        render(<OptimizerPage />);
        fireEvent.click(screen.getByRole("button", { name: "AI model" }));

        fireEvent.change(screen.getByLabelText("Original Prompt"), {
            target: { value: "Write a clear implementation plan." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Optimize & estimate cost/i })[0]);

        expect(await screen.findByText("EN")).toBeTruthy();
        expect(screen.queryByText("English compact suggestion")).toBeNull();
    });

    it("normalizes a legacy optimize response with missing cost fields", async () => {
        apiJsonMock.mockResolvedValueOnce({
            text: "Write clear implementation plan.",
            before_chars: 40,
            after_chars: 32,
            before_tokens: 8,
            after_tokens: 5,
            saved_percent: 37.5,
            changed: true,
        });

        render(<OptimizerPage />);
        fireEvent.click(screen.getByRole("button", { name: "AI model" }));

        fireEvent.change(screen.getByLabelText("Original Prompt"), {
            target: { value: "Write a clear implementation plan." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Optimize & estimate cost/i })[0]);

        expect(await screen.findByText("Not detected")).toBeTruthy();
        expect(screen.queryByText("English compact suggestion")).toBeNull();
    });

    it("hides the English compact suggestion when the variant equals the main optimized text", async () => {
        apiJsonMock.mockResolvedValueOnce({
            text: "Summarize PDF and write plan.",
            before_chars: 60,
            after_chars: 30,
            before_tokens: 18,
            after_tokens: 7,
            saved_percent: 61.1,
            changed: true,
            provider: "openrouter",
            model: "openai/gpt-oss-20b",
            source_language: "tr",
            tokenizer_method: "tiktoken:o200k_base:estimated",
            estimated_input_cost_usd: 0.0000018,
            estimated_output_cost_usd: 0.0000007,
            estimated_savings_usd: 0.0000011,
            english_variant: "Summarize PDF and write plan.",
            english_variant_tokens: 7,
            english_variant_cost_usd: 0.0000007,
            warnings: [],
        });

        render(<OptimizerPage />);
        fireEvent.click(screen.getByRole("button", { name: "AI model" }));

        fireEvent.change(screen.getByLabelText("Original Prompt"), {
            target: { value: "Bu PDF'i ozetle ve plan yaz." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Optimize & estimate cost/i })[0]);

        expect(await screen.findByText("TR")).toBeTruthy();
        expect(screen.queryByText("English compact suggestion")).toBeNull();
    });

    it("renders warnings even when the English compact panel is hidden", async () => {
        apiJsonMock.mockResolvedValueOnce({
            text: "Write clear plan.",
            before_chars: 40,
            after_chars: 18,
            before_tokens: 8,
            after_tokens: 4,
            saved_percent: 50,
            changed: true,
            provider: "openrouter",
            model: "openai/gpt-oss-20b",
            source_language: "en",
            tokenizer_method: "tiktoken:o200k_base:estimated",
            estimated_input_cost_usd: 0.0000004,
            estimated_output_cost_usd: 0.0000002,
            estimated_savings_usd: 0.0000002,
            english_variant: "",
            english_variant_tokens: 0,
            english_variant_cost_usd: 0,
            warnings: ["Optimized output uses more tokens than the input; consider keeping the original."],
        });

        render(<OptimizerPage />);
        fireEvent.click(screen.getByRole("button", { name: "AI model" }));

        fireEvent.change(screen.getByLabelText("Original Prompt"), {
            target: { value: "Write a clear plan." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Optimize & estimate cost/i })[0]);

        expect(
            await screen.findByText(
                "Optimized output uses more tokens than the input; consider keeping the original.",
            ),
        ).toBeTruthy();
        expect(screen.queryByText("English compact suggestion")).toBeNull();
    });

    it("formats sub-cent costs as dollar amounts and keeps zero as $0", async () => {
        apiJsonMock.mockResolvedValueOnce({
            text: "ok",
            before_chars: 5,
            after_chars: 2,
            before_tokens: 2,
            after_tokens: 1,
            saved_percent: 50,
            changed: true,
            provider: "openrouter",
            model: "openai/gpt-oss-20b",
            source_language: "en",
            tokenizer_method: "tiktoken:o200k_base:estimated",
            estimated_input_cost_usd: 0.00000017,
            estimated_output_cost_usd: 0,
            estimated_savings_usd: 0.00000017,
            english_variant: "",
            english_variant_tokens: 0,
            english_variant_cost_usd: 0,
            warnings: [],
        });

        render(<OptimizerPage />);
        fireEvent.click(screen.getByRole("button", { name: "AI model" }));

        fireEvent.change(screen.getByLabelText("Original Prompt"), {
            target: { value: "ok" },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Optimize & estimate cost/i })[0]);

        const inputCostNode = await screen.findByText(/input cost$/);
        expect(inputCostNode.textContent).toMatch(/\$0\.00000017\s+input cost/);
        const optimizedCostNode = screen.getByText(/optimized cost$/);
        expect(optimizedCostNode.textContent).toMatch(/^\$0\s+optimized cost/);
    });

    it("sends the English variant — not the main optimized output — to the compiler from the English compact panel", async () => {
        apiJsonMock.mockResolvedValueOnce({
            text: "PDF'i ozetle. Junior gelistirici icin uygulama plani yaz.",
            before_chars: 96,
            after_chars: 62,
            before_tokens: 34,
            after_tokens: 21,
            saved_percent: 38.2,
            changed: true,
            provider: "openrouter",
            model: "openai/gpt-oss-20b",
            source_language: "tr",
            tokenizer_method: "tiktoken:o200k_base:estimated",
            estimated_input_cost_usd: 0.0000017,
            estimated_output_cost_usd: 0.0000011,
            estimated_savings_usd: 0.0000006,
            english_variant: "Summarize PDF. Write implementation plan for junior developer.",
            english_variant_tokens: 13,
            english_variant_cost_usd: 0.0000007,
            warnings: [],
        });

        render(<OptimizerPage />);
        fireEvent.click(screen.getByRole("button", { name: "AI model" }));

        fireEvent.change(screen.getByLabelText("Original Prompt"), {
            target: { value: "Bu PDF'i ozetle ve junior gelistirici icin uygulama plani yaz." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Optimize & estimate cost/i })[0]);

        expect(await screen.findByRole("heading", { name: "English compact suggestion" })).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Send English variant to compiler" }));

        expect(localStorage.getItem("promptc_compiler_prompt")).toBe(
            "Summarize PDF. Write implementation plan for junior developer.",
        );
        expect(routerPushMock).toHaveBeenCalledWith("/");
    });

    it("still sends the main optimized output — not the English variant — from the primary Send to Compiler button", async () => {
        apiJsonMock.mockResolvedValueOnce({
            text: "PDF'i ozetle. Junior gelistirici icin uygulama plani yaz.",
            before_chars: 96,
            after_chars: 62,
            before_tokens: 34,
            after_tokens: 21,
            saved_percent: 38.2,
            changed: true,
            provider: "openrouter",
            model: "openai/gpt-oss-20b",
            source_language: "tr",
            tokenizer_method: "tiktoken:o200k_base:estimated",
            estimated_input_cost_usd: 0.0000017,
            estimated_output_cost_usd: 0.0000011,
            estimated_savings_usd: 0.0000006,
            english_variant: "Summarize PDF. Write implementation plan for junior developer.",
            english_variant_tokens: 13,
            english_variant_cost_usd: 0.0000007,
            warnings: [],
        });

        render(<OptimizerPage />);
        fireEvent.click(screen.getByRole("button", { name: "AI model" }));

        fireEvent.change(screen.getByLabelText("Original Prompt"), {
            target: { value: "Bu PDF'i ozetle ve junior gelistirici icin uygulama plani yaz." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Optimize & estimate cost/i })[0]);

        await screen.findByRole("button", { name: "Send optimized result to compiler" });
        fireEvent.click(screen.getByRole("button", { name: "Send optimized result to compiler" }));

        expect(localStorage.getItem("promptc_compiler_prompt")).toBe(
            "PDF'i ozetle. Junior gelistirici icin uygulama plani yaz.",
        );
        expect(routerPushMock).toHaveBeenCalledWith("/");
    });

    it("switches to the browser engine without sending a second model request", async () => {
        apiJsonMock.mockRejectedValueOnce(new Error("Provider is missing an API key."));

        render(<OptimizerPage />);
        fireEvent.click(screen.getByRole("button", { name: "AI model" }));

        fireEvent.change(screen.getByLabelText("Original Prompt"), {
            target: { value: "Please can you kindly summarize this verbose prompt for me, thank you." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Optimize & estimate cost/i })[0]);

        expect(await screen.findByText("Cloud Optimizer Alert")).toBeTruthy();
        expect(apiJsonMock).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole("button", { name: "Switch to Local Heuristics (Offline)" }));

        // The fallback must run the offline heuristic path directly, not re-issue the
        // cloud request that just failed (previously a setTimeout-after-setState bug
        // meant handleOptimize closed over the stale "openrouter" provider state).
        expect(await screen.findByText("Optimized in this browser. No model request was sent.")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Browser" })).toHaveAttribute("aria-pressed", "true");
        expect(apiJsonMock).toHaveBeenCalledTimes(1);
        expect(screen.queryByText("Cloud Optimizer Alert")).toBeNull();
    });

    it("keeps code, URLs, inline literals, and placeholders intact in local mode", async () => {
        render(<OptimizerPage />);

        const source = [
            "Please use `please_function` and keep {{project_id}}.",
            "https://example.com/please?project={{project_id}}",
            "```python",
            "# please keep this comment",
            "return `literal`",
            "```",
        ].join("\n");
        fireEvent.change(screen.getByLabelText("Original Prompt"), {
            target: { value: source },
        });
        fireEvent.change(screen.getByLabelText("Estimate model"), {
            target: { value: "local:offline" },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Optimize & estimate cost/i })[0]);

        const result = await screen.findByRole("textbox", { name: "Optimized Result" });
        const output = (result as HTMLTextAreaElement).value;
        expect(output).toContain("`please_function`");
        expect(output).toContain("{{project_id}}");
        expect(output).toContain("https://example.com/please?project={{project_id}}");
        expect(output).toContain("# please keep this comment");
    });

    it("preserves long fences, indented code, quoted words and marker-like text locally", async () => {
        render(<OptimizerPage />);
        const source =
            "__PROMPTC_PROTECTED_0__ and `please`\n````md\n```python\nplease  keep\n```\n````\n    please  keep this code\nReturn the word 'please'.\n";
        fireEvent.change(screen.getByLabelText("Original Prompt"), { target: { value: source } });
        fireEvent.change(screen.getByLabelText("Estimate model"), { target: { value: "local:offline" } });
        fireEvent.click(screen.getAllByRole("button", { name: /Optimize & estimate cost/i })[0]);
        expect(await screen.findByRole("textbox", { name: "Optimized Result" })).toHaveValue(source);
        expect(apiJsonMock).not.toHaveBeenCalled();
    });

    it("warns when local output exceeds the selected token target without truncating content", async () => {
        render(<OptimizerPage />);
        const source = "中文".repeat(150);
        fireEvent.change(screen.getByLabelText("Original Prompt"), { target: { value: source } });
        fireEvent.change(screen.getByLabelText("Estimate model"), { target: { value: "local:offline" } });
        fireEvent.change(screen.getByLabelText("Max Tokens"), { target: { value: "100" } });
        fireEvent.click(screen.getAllByRole("button", { name: /Optimize & estimate cost/i })[0]);
        expect(await screen.findByText(/exceeds your 100-token target/)).toBeTruthy();
        expect(screen.getByRole("textbox", { name: "Optimized Result" })).toHaveValue(source);
    });
});
