import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Home from "../page";

const useCompilerMock = vi.fn();
const useContextManagerMock = vi.fn();

vi.mock("../hooks/useCompiler", () => ({
    useCompiler: () => useCompilerMock(),
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({
        push: vi.fn(),
    }),
}));

vi.mock("../hooks/useContextManager", () => ({
    useContextManager: () => useContextManagerMock(),
}));

vi.mock("../components/ContextManager", () => ({
    default: () => <div data-testid="context-manager" />,
}));

vi.mock("../components/OutputSkeleton", () => ({
    default: () => <div data-testid="output-skeleton" />,
}));

describe("RAG context scope banner", () => {
    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        useCompilerMock.mockReturnValue({
            loading: false,
            result: null,
            status: "Ready",
            lastError: null,
            securityFindings: [],
            redactedText: "",
            runCompile: vi.fn(),
            retry: vi.fn(),
            resolveSecurityDecision: vi.fn(),
            cancelSecurityReview: vi.fn(),
        });
    });

    it("keeps retrieved excerpts out of Agent Lab controls and drops them after detach", () => {
        const state = {
            indexStats: { docs: 1, chunks: 1, total_bytes: 90 },
            contextAttached: true,
            contextSource: "library",
        };
        useContextManagerMock.mockReturnValue(state);
        const compiler = useCompilerMock();
        const { rerender } = render(<Home />);
        fireEvent.change(screen.getByLabelText("Describe what you want compiled"), {
            target: { value: "Write a short setup guide." },
        });
        fireEvent.click(screen.getByRole("button", { name: /Compile Prompt/i }));
        useCompilerMock.mockReturnValue({
            ...compiler,
            result: {
                user_prompt: "GUIDE",
                expanded_prompt_v2: "Setup including the context",
                ir_v2: { metadata: { context_snippets: [{ path: "guide.md", snippet: "Use npm ci." }] } },
            },
        });
        rerender(<Home />);
        const compare = () => {
            fireEvent.click(screen.getByRole("button", { name: "Compare in Agent Lab" }));
            return JSON.parse(sessionStorage.getItem("promptc_bridge_v1") ?? "{}").input;
        };
        expect(compare()).toMatchObject({
            context: "guide.md\nUse npm ci.",
            compiled: "",
            prompt: "Write a short setup guide.",
        });
        useContextManagerMock.mockReturnValue({ ...state, contextAttached: false, contextSource: "none" });
        rerender(<Home />);
        expect(compare()).toMatchObject({ context: "", compiled: "" });
    });

    it("does not show active RAG banner for persisted docs until attached", () => {
        useContextManagerMock.mockReturnValue({
            indexStats: { docs: 2858, chunks: 6899, total_bytes: 1_000_000 },
            contextAttached: false,
            contextSource: "none",
            attachContext: vi.fn(),
            detachContext: vi.fn(),
        });

        render(<Home />);

        expect(screen.queryByText("RAG Context Active")).toBeNull();
    });

    it("shows active RAG banner with detach when session scope is attached", () => {
        const detachContext = vi.fn();
        useContextManagerMock.mockReturnValue({
            indexStats: { docs: 2, chunks: 8, total_bytes: 4096 },
            contextAttached: true,
            contextSource: "library",
            attachContext: vi.fn(),
            detachContext,
        });

        render(<Home />);

        expect(screen.getByText("RAG Context Active")).toBeTruthy();
        expect(screen.getByText("2 docs attached")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Detach" }));
        expect(detachContext).toHaveBeenCalledTimes(1);
    });
});
