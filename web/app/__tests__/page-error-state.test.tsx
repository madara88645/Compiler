import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Home from "../page";
import { VERDICT_META } from "../components/ReadinessBanner";

const retryMock = vi.fn();
const useCompilerMock = vi.fn();

vi.mock("../hooks/useCompiler", () => ({
    useCompiler: () => useCompilerMock(),
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({
        push: vi.fn(),
    }),
}));

vi.mock("../components/ContextManager", () => ({
    default: () => <div data-testid="context-manager" />,
}));

vi.mock("../components/OutputSkeleton", () => ({
    default: () => <div data-testid="output-skeleton" />,
}));

describe("Prompt Compiler home", () => {
    afterEach(() => vi.unstubAllGlobals());
    beforeEach(() => {
        localStorage.clear();
        retryMock.mockReset();
        vi.stubGlobal(
            "fetch",
            vi.fn(async () =>
                Response.json({
                    enabled: true,
                    compiler: true,
                    models: [
                        {
                            id: "openai::sample",
                            label: "Sample",
                            provider: "openai",
                            providerName: "OpenAI",
                            source: "server",
                        },
                    ],
                }),
            ),
        );
        useCompilerMock.mockReturnValue({
            loading: false,
            result: null,
            status: "Error",
            lastError: new Error(
                "Could not reach the backend. Check the API URL or make sure the server is running.",
            ),
            securityFindings: [],
            redactedText: "",
            runCompile: vi.fn(),
            retry: retryMock,
            resolveSecurityDecision: vi.fn(),
            cancelSecurityReview: vi.fn(),
        });
    });

    async function attemptCompile() {
        render(<Home />);
        await screen.findByText("OpenRouter · may use credits");
        const input = screen.getByLabelText("Describe what you want compiled");
        fireEvent.change(input, { target: { value: "Summarize the meeting notes." } });
        fireEvent.click(screen.getByRole("button", { name: /Compile Prompt/i }));
        return input;
    }

    it("keeps compile failures visible in the output workspace", async () => {
        await attemptCompile();
        expect(screen.getByText(/may already have used credits/)).toBeTruthy();

        expect(screen.getByText("Compile failed")).toBeTruthy();
        expect(
            screen.getByText(
                "Could not reach the backend. Check the API URL or make sure the server is running.",
            ),
        ).toBeTruthy();

        const headerRetry = screen.getByText("Retry");
        expect(headerRetry).toHaveAttribute("aria-label", "Retry compile");

        fireEvent.click(screen.getAllByRole("button", { name: "Retry compile" })[0]);

        expect(retryMock).toHaveBeenCalledTimes(1);
    });

    it.each(["rules", "model", "mode", "text"])("hides both retries after changing %s", async (change) => {
        const input = await attemptCompile();
        expect(screen.getAllByRole("button", { name: "Retry compile" })).toHaveLength(2);
        if (change === "rules") fireEvent.click(screen.getByRole("switch", { name: "Rules only" }));
        if (change === "model")
            fireEvent.change(screen.getByLabelText("Compiler model"), {
                target: { value: "openai::sample" },
            });
        if (change === "mode") fireEvent.click(screen.getByRole("switch", { name: "Conservative mode ON" }));
        if (change === "text") fireEvent.change(input, { target: { value: "New task" } });

        expect(screen.queryByRole("button", { name: "Retry compile" })).toBeNull();
        expect(screen.getByText(/Input or settings changed/)).toBeTruthy();
        expect(screen.getByRole("button", { name: /Compile Prompt/i })).toBeEnabled();
        expect(retryMock).not.toHaveBeenCalled();
    });

    it("shows loading skeleton instead of stale result during recompile", () => {
        useCompilerMock.mockReturnValue({
            loading: true,
            result: { system_prompt: "old result should not render while loading" },
            status: "Generating...",
            lastError: null,
            securityFindings: [],
            redactedText: "",
            runCompile: vi.fn(),
            retry: retryMock,
            resolveSecurityDecision: vi.fn(),
            cancelSecurityReview: vi.fn(),
        });

        render(<Home />);

        expect(screen.getByTestId("output-skeleton")).toBeTruthy();
        expect(screen.queryByText("old result should not render while loading")).toBeNull();
    });

    it("shows the readiness check guide on the empty state", () => {
        useCompilerMock.mockReturnValue({
            loading: false,
            result: null,
            status: "Ready",
            lastError: null,
            securityFindings: [],
            redactedText: "",
            runCompile: vi.fn(),
            retry: retryMock,
            resolveSecurityDecision: vi.fn(),
            cancelSecurityReview: vi.fn(),
        });

        render(<Home />);

        expect(screen.getByRole("heading", { name: "Readiness checks" })).toBeTruthy();
        expect(screen.getByText(VERDICT_META.ready.meaning)).toBeTruthy();
    });
});
