import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import BenchmarkPage from "./page";
import { routerModels } from "../components/ConnectedModels";
import { useServerFeatures } from "../components/Studio";
import { apiJson } from "@/config";

vi.mock("@/config", async () => {
    const actual = await vi.importActual<typeof import("@/config")>("@/config");
    return {
        ...actual,
        apiJson: vi.fn(),
    };
});

vi.mock("../lib/showError", () => ({
    showError: vi.fn(),
}));

vi.mock("../components/Studio", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../components/Studio")>()),
    useServerFeatures: vi.fn(() => ({ enabled: true, compiler: true, models: routerModels })),
}));

vi.mock("../components/DiffViewer", () => ({
    default: ({ oldText, newText }: { oldText: string; newText: string }) => (
        <div data-testid="diff-viewer">
            <div>{oldText}</div>
            <div>{newText}</div>
        </div>
    ),
}));

const apiJsonMock = vi.mocked(apiJson);

describe("Benchmark page", () => {
    beforeEach(() => {
        vi.useRealTimers();
        apiJsonMock.mockReset();
        localStorage.clear();
    });

    it("keeps the demo local on a server with no live model access", () => {
        vi.mocked(useServerFeatures).mockReturnValue({ enabled: false, compiler: false, models: routerModels });
        try {
            render(<BenchmarkPage />);
            expect(screen.getByRole("button", { name: "Recorded replies" })).toHaveAttribute(
                "aria-pressed",
                "true",
            );
            fireEvent.click(screen.getByRole("button", { name: "Worked example" }));
            expect(screen.getByLabelText("Model")).toHaveValue("mock");
            fireEvent.click(screen.getByRole("button", { name: /Run Benchmark/ }));
            expect(apiJsonMock).not.toHaveBeenCalled();
            expect(screen.getByText("Sample data")).toBeVisible();
        } finally {
            vi.mocked(useServerFeatures).mockReturnValue({ enabled: true, compiler: true, models: routerModels });
        }
    });

    it("shows the judge, negative change, and clears stale scores on edit", async () => {
        apiJsonMock.mockResolvedValueOnce({
            version: 2,
            judge_method: "heuristic",
            compiled_prompt: "Try this",
            raw_output: "Raw",
            compiled_output: "Compiled",
            processing_ms: 34,
            winner: "raw",
            improvement_score: -12.5,
            metrics: {
                safety: { raw: 8, compiled: 7 },
                clarity: { raw: 8, compiled: 7 },
                conciseness: { raw: 8, compiled: 7 },
            },
        });
        render(<BenchmarkPage />);
        const input = screen.getByLabelText("Benchmark prompt input");
        fireEvent.change(input, { target: { value: "Summarize the notes" } });
        fireEvent.click(screen.getByRole("button", { name: /Run Benchmark/ }));
        expect(await screen.findByText("-12.5%")).toBeVisible();
        expect(screen.getByText("Rule-based fallback")).toBeVisible();
        fireEvent.change(input, { target: { value: "Summarize the notes in Spanish" } });
        expect(screen.queryByText("-12.5%")).toBeNull();
    });

    it("lets the user switch into mock mode and shows the demo banner", async () => {
        vi.useFakeTimers();

        render(<BenchmarkPage />);

        fireEvent.change(screen.getByLabelText("Model"), {
            target: { value: "mock" },
        });

        expect(
            screen.getByText("The demo uses a fixed sample task. Your prompt stays in this browser."),
        ).toBeTruthy();

        fireEvent.change(screen.getByLabelText("Benchmark prompt input"), {
            target: { value: "Explain how a prompt compiler helps." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Run Benchmark/i })[0]);

        await act(async () => {
            await vi.advanceTimersByTimeAsync(1200);
        });

        expect(apiJsonMock).not.toHaveBeenCalled();
        expect(screen.getByText("Sample data")).toBeTruthy();
        expect(screen.getByText("Demo result")).toBeTruthy();
        expect(screen.getByText("+10%")).toBeTruthy();
    });

    it("submits the default OpenRouter model and prompt to the benchmark route", async () => {
        apiJsonMock.mockResolvedValueOnce({
            version: 2,
            judge_method: "llm",
            compiled_prompt: "Compiled version",
            raw_output: "Raw answer",
            compiled_output: "Compiled answer",
            metrics: {
                safety: { raw: 6, compiled: 9 },
                clarity: { raw: 5, compiled: 9 },
                conciseness: { raw: 5, compiled: 8 },
            },
            processing_ms: 4321,
            winner: "compiled",
            improvement_score: 35,
        });

        render(<BenchmarkPage />);

        fireEvent.change(screen.getByLabelText("Benchmark prompt input"), {
            target: { value: "  Write a safer onboarding checklist.  " },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Run Benchmark/i })[0]);

        await waitFor(() => expect(apiJsonMock).toHaveBeenCalledTimes(1));

        const [path, options] = apiJsonMock.mock.calls[0];
        expect(path).toBe("/benchmark/lab/compare");
        expect(JSON.parse(String(options?.body))).toEqual({
            text: "Write a safer onboarding checklist.",
            model: "openai/gpt-oss-20b",
            judge_model: "openai/gpt-5.6-luna",
        });

        expect(await screen.findByText("Benchmark complete (4321ms)")).toBeTruthy();
        expect(screen.getByText("COMPILED PROMPT")).toBeTruthy();
    });

    it("requests a second blind judgment only on opt-in and warns if the order changes the winner", async () => {
        apiJsonMock.mockResolvedValueOnce({
            version: 2,
            judge_method: "llm",
            compiled_prompt: "Compiled version",
            raw_output: "Raw answer",
            compiled_output: "Compiled answer",
            metrics: {
                safety: { raw: 6, compiled: 6 },
                clarity: { raw: 6, compiled: 6 },
                conciseness: { raw: 6, compiled: 6 },
            },
            processing_ms: 4000,
            winner: "tie",
            improvement_score: 0,
            order_check: "disagreement",
            order_deltas: [1, -1],
            evaluation_note: "Opposite preferences. Review manually.",
        });
        render(<BenchmarkPage />);
        fireEvent.change(screen.getByLabelText("Benchmark prompt input"), {
            target: { value: "Summarize the attached review." },
        });
        fireEvent.click(screen.getByLabelText("Check both answer orders"));
        expect(screen.getByText(/Up to four billable/)).toBeVisible();
        fireEvent.click(screen.getByRole("button", { name: /Run Benchmark/i }));
        expect(await screen.findByText("ORDER SENSITIVE")).toBeVisible();
        expect(screen.getByText(/Order 1 · \+1\.00/)).toBeVisible();
        expect(JSON.parse(String(apiJsonMock.mock.calls[0][1]?.body))).toMatchObject({
            reverse_order_check: true,
        });
        expect(screen.getByText("Opposite preferences. Review manually.")).toBeVisible();
    });

    it("offers a mock-engine fallback when the real-model request fails for auth reasons", async () => {
        apiJsonMock.mockRejectedValueOnce(new Error("401 unauthorized"));

        render(<BenchmarkPage />);

        fireEvent.change(screen.getByLabelText("Benchmark prompt input"), {
            target: { value: "Explain rate limiting." },
        });
        fireEvent.change(screen.getByLabelText("Model"), {
            target: { value: "openai/gpt-oss-120b" },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Run Benchmark/i })[0]);

        expect(await screen.findByText("Cloud Benchmark Unavailable")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "View worked example" }));

        expect(screen.getByText("Ready")).toBeTruthy();
        expect(screen.queryByText("Cloud Benchmark Unavailable")).toBeNull();
        expect((screen.getByLabelText("Model") as HTMLSelectElement).value).toBe("mock");
    });

    it("ends loading and shows a visible error when the benchmark request fails", async () => {
        apiJsonMock.mockRejectedValueOnce(new Error("Benchmark model request failed"));

        render(<BenchmarkPage />);

        fireEvent.change(screen.getByLabelText("Benchmark prompt input"), {
            target: { value: "Explain rate limiting." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Run Benchmark/i })[0]);

        expect(await screen.findByText("Benchmark failed")).toBeTruthy();
        expect(screen.getByText("Benchmark Issue")).toBeTruthy();

        // Loading state cleared: button is no longer "Running..." and is re-enabled.
        expect(screen.queryByText("Running...")).toBeNull();
        const runButton = screen.getByRole("button", { name: /Run Benchmark/i }) as HTMLButtonElement;
        expect(runButton.disabled).toBe(false);
    });

    it("does not stay stuck on Running when the request never resolves", async () => {
        vi.useFakeTimers();
        // Simulate a request that hangs forever (never resolves or rejects).
        apiJsonMock.mockReturnValueOnce(new Promise<never>(() => {}));

        render(<BenchmarkPage />);

        fireEvent.change(screen.getByLabelText("Benchmark prompt input"), {
            target: { value: "Explain rate limiting." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Run Benchmark/i })[0]);

        // While in flight the button shows the running state.
        expect(screen.getByText("Running...")).toBeTruthy();

        // Advance past the client-side benchmark timeout (default 60s).
        await act(async () => {
            await vi.advanceTimersByTimeAsync(60_000);
        });

        expect(screen.getByText("Benchmark failed")).toBeTruthy();
        expect(screen.getByText("Benchmark Issue")).toBeTruthy();
        expect(screen.getAllByText(/Benchmark timed out/i).length).toBeGreaterThan(0);

        // Loading state cleared: button reset and re-enabled, not stuck on "Running...".
        expect(screen.queryByText("Running...")).toBeNull();
        const runButton = screen.getByRole("button", { name: /Run Benchmark/i }) as HTMLButtonElement;
        expect(runButton.disabled).toBe(false);
    });

    it("shows an error instead of crashing when the response is malformed", async () => {
        apiJsonMock.mockResolvedValueOnce({ unexpected: "shape" } as never);

        render(<BenchmarkPage />);

        fireEvent.change(screen.getByLabelText("Benchmark prompt input"), {
            target: { value: "Explain rate limiting." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /Run Benchmark/i })[0]);

        expect(await screen.findByText("Benchmark failed")).toBeTruthy();
        expect(screen.getByText("Benchmark Issue")).toBeTruthy();
        expect(screen.queryByText("Running...")).toBeNull();
    });

    it("recovers on retry after a failed run", async () => {
        apiJsonMock.mockRejectedValueOnce(new Error("Benchmark model request failed")).mockResolvedValueOnce({
            version: 2,
            judge_method: "llm",
            compiled_prompt: "Compiled version",
            raw_output: "Raw answer",
            compiled_output: "Compiled answer",
            metrics: {
                safety: { raw: 6, compiled: 9 },
                clarity: { raw: 5, compiled: 9 },
                conciseness: { raw: 5, compiled: 8 },
            },
            processing_ms: 4321,
            winner: "compiled",
            improvement_score: 35,
        });

        render(<BenchmarkPage />);

        fireEvent.change(screen.getByLabelText("Benchmark prompt input"), {
            target: { value: "Explain rate limiting." },
        });

        fireEvent.click(screen.getAllByRole("button", { name: /Run Benchmark/i })[0]);
        expect(await screen.findByText("Benchmark failed")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: /Run Benchmark/i }));
        expect(await screen.findByText("Benchmark complete (4321ms)")).toBeTruthy();
        expect(screen.getByText("COMPILED PROMPT")).toBeTruthy();
        expect(apiJsonMock).toHaveBeenCalledTimes(2);
    });

    it("ignores a second click while a benchmark run is already in flight", async () => {
        let resolveRequest: (value: unknown) => void = () => {};
        apiJsonMock.mockReturnValueOnce(
            new Promise((resolve) => {
                resolveRequest = resolve;
            }),
        );

        render(<BenchmarkPage />);

        fireEvent.change(screen.getByLabelText("Benchmark prompt input"), {
            target: { value: "Explain rate limiting." },
        });

        const runButton = screen.getAllByRole("button", { name: /Run Benchmark/i })[0];
        fireEvent.click(runButton);
        fireEvent.click(runButton);
        fireEvent.click(runButton);

        expect(apiJsonMock).toHaveBeenCalledTimes(1);

        await act(async () => {
            resolveRequest({
                version: 2,
                judge_method: "llm",
                compiled_prompt: "Compiled version",
                raw_output: "Raw answer",
                compiled_output: "Compiled answer",
                metrics: {
                    safety: { raw: 6, compiled: 9 },
                    clarity: { raw: 5, compiled: 9 },
                    conciseness: { raw: 5, compiled: 8 },
                },
                processing_ms: 4321,
                winner: "compiled",
                improvement_score: 35,
            });
        });

        expect(await screen.findByText("Benchmark complete (4321ms)")).toBeTruthy();
        expect(apiJsonMock).toHaveBeenCalledTimes(1);
    });

    it("does not trigger a second run when Cmd+Enter repeats from a held key", async () => {
        apiJsonMock.mockResolvedValueOnce({
            version: 2,
            judge_method: "llm",
            compiled_prompt: "Compiled version",
            raw_output: "Raw answer",
            compiled_output: "Compiled answer",
            metrics: {
                safety: { raw: 6, compiled: 9 },
                clarity: { raw: 5, compiled: 9 },
                conciseness: { raw: 5, compiled: 8 },
            },
            processing_ms: 4321,
            winner: "compiled",
            improvement_score: 35,
        });

        render(<BenchmarkPage />);

        const textarea = screen.getByLabelText("Benchmark prompt input");
        fireEvent.change(textarea, {
            target: { value: "Explain rate limiting." },
        });

        fireEvent.keyDown(textarea, { key: "Enter", metaKey: true, repeat: true });
        fireEvent.keyDown(textarea, { key: "Enter", metaKey: true, repeat: true });

        expect(apiJsonMock).not.toHaveBeenCalled();

        fireEvent.keyDown(textarea, { key: "Enter", metaKey: true, repeat: false });

        await waitFor(() => expect(apiJsonMock).toHaveBeenCalledTimes(1));
    });
});
