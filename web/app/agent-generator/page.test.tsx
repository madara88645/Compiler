import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Enable the repo-context UI before the page module is evaluated. The flag is read
// at module load (`process.env.NEXT_PUBLIC_REPO_CONTEXT_ENABLED === "true"`), so we
// have to set it via vi.hoisted to run before the import below.
vi.hoisted(() => {
    process.env.NEXT_PUBLIC_REPO_CONTEXT_ENABLED = "true";
});

import AgentGeneratorPage from "./page";
import { apiJson } from "@/config";

vi.mock("@/config", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/config")>();
    return {
        ...actual,
        apiJson: vi.fn(),
        buildGeneratorApiHeaders: (headers: HeadersInit = {}) => headers,
    };
});

vi.mock("../components/InfoButton", () => ({
    default: ({ title }: { title: string }) => <button type="button">{title}</button>,
}));

vi.mock("../components/ContextManager", () => ({
    default: () => <div data-testid="context-manager" />,
}));

vi.mock("../hooks/useContextManager", () => ({
    useContextManager: () => ({
        contextAttached: false,
        contextSource: "none",
        indexStats: null,
        attachContext: vi.fn(),
        detachContext: vi.fn(),
    }),
}));

vi.mock("./components/ExportPanel", () => ({
    default: () => null,
}));

vi.mock("../lib/showError", () => ({
    showError: vi.fn(),
}));

const apiJsonMock = vi.mocked(apiJson);
const plainAgentResponse = {
    system_prompt: "# Plain Agent",
    example_code_requested: false,
    example_code_present: false,
    example_code_warning: null,
};

describe("Agent Generator page", () => {
    beforeEach(() => {
        vi.stubEnv("NEXT_PUBLIC_REPO_CONTEXT_ENABLED", "true");
    });

    beforeEach(() => {
        apiJsonMock.mockReset();
        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: {
                writeText: vi.fn().mockResolvedValue(undefined),
            },
        });
    });

    it("previews the current workflow on request, omits attachments and clears stale matches", async () => {
        apiJsonMock.mockReset();
        apiJsonMock.mockResolvedValueOnce({
            language: "tr",
            profile: "tests",
            signals: ["testleri yaz"],
            deliverable: "Örnek sınır değerlerini doğrula.",
        });
        render(<AgentGeneratorPage />);
        const description = "Birim testleri yaz.";
        fireEvent.change(screen.getByLabelText("Agent Description"), { target: { value: description } });
        expect(apiJsonMock).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Preview workflow" }));
        expect(await screen.findByText("Örnek sınır değerlerini doğrula.")).toBeVisible();
        const [path, options] = apiJsonMock.mock.calls[0];
        expect(path).toBe("/authoring/preview");
        expect(JSON.parse(String(options?.body))).toEqual({
            kind: "agent",
            description,
            language: "auto",
            profile: "auto",
        });
        fireEvent.change(screen.getByLabelText("Workflow"), { target: { value: "research" } });
        expect(screen.queryByText("Örnek sınır değerlerini doğrula.")).toBeNull();
        expect(apiJsonMock).toHaveBeenCalledTimes(1);
        apiJsonMock.mockReset();
    });

    it("analyzes a GitHub repo and includes repo_context in the generate request", async () => {
        apiJsonMock
            .mockResolvedValueOnce({
                normalized_repo_url: "https://github.com/openai/openai-python",
                repo_full_name: "openai/openai-python",
                default_branch: "main",
                summary: "Python SDK repo with a compact README and clear manifest signals.",
                highlights: ["Python package", "README present"],
                files_used: ["README.md", "pyproject.toml"],
                detected_stack: ["Python", "httpx"],
            })
            .mockResolvedValueOnce({
                system_prompt: "# Repo-aware Agent",
                example_code_requested: false,
                example_code_present: false,
                example_code_warning: null,
            });

        render(<AgentGeneratorPage />);

        fireEvent.change(screen.getByLabelText("Agent Description"), {
            target: { value: "Review this repo and generate an agent." },
        });
        fireEvent.change(screen.getByLabelText("GitHub Repo URL"), {
            target: { value: "https://github.com/openai/openai-python" },
        });

        fireEvent.click(screen.getByRole("button", { name: "Analyze Repo" }));

        await screen.findByText("openai/openai-python");
        expect(
            screen.getByText("Python SDK repo with a compact README and clear manifest signals."),
        ).toBeTruthy();

        fireEvent.click(screen.getAllByTitle("Generate Agent")[0]!);

        await waitFor(() => expect(apiJsonMock).toHaveBeenCalledTimes(2));

        expect(apiJsonMock.mock.calls[0]?.[0]).toBe("/repo-context/github");
        expect(JSON.parse(String(apiJsonMock.mock.calls[0]?.[1]?.body))).toEqual({
            repo_url: "https://github.com/openai/openai-python",
        });

        expect(apiJsonMock.mock.calls[1]?.[0]).toBe("/agent-generator/generate");
        expect(JSON.parse(String(apiJsonMock.mock.calls[1]?.[1]?.body))).toEqual({
            engine: "local",
            description: "Review this repo and generate an agent.",
            multi_agent: false,
            include_example_code: false,
            enable_context_retrieval: false,
            repo_context: {
                normalized_repo_url: "https://github.com/openai/openai-python",
                repo_full_name: "openai/openai-python",
                default_branch: "main",
                summary: "Python SDK repo with a compact README and clear manifest signals.",
                highlights: ["Python package", "README present"],
                files_used: ["README.md", "pyproject.toml"],
                detected_stack: ["Python", "httpx"],
            },
        });
    });

    it("shows a warning when repo analysis fails but still generates without repo context", async () => {
        apiJsonMock
            .mockRejectedValueOnce(new Error("Repository analysis failed"))
            .mockResolvedValueOnce(plainAgentResponse);

        render(<AgentGeneratorPage />);

        fireEvent.change(screen.getByLabelText("Agent Description"), {
            target: { value: "Build a safe agent." },
        });
        fireEvent.change(screen.getByLabelText("GitHub Repo URL"), {
            target: { value: "https://github.com/openai/openai-python" },
        });

        fireEvent.click(screen.getByRole("button", { name: "Analyze Repo" }));
        expect(await screen.findByText("Repository analysis failed")).toBeTruthy();

        fireEvent.click(screen.getAllByTitle("Generate Agent")[0]!);

        await waitFor(() => expect(apiJsonMock).toHaveBeenCalledTimes(2));
        expect(JSON.parse(String(apiJsonMock.mock.calls[1]?.[1]?.body))).toEqual({
            engine: "local",
            description: "Build a safe agent.",
            multi_agent: false,
            include_example_code: false,
            enable_context_retrieval: false,
        });
    });

    it("offers starter tasks and an editable brief before generating", () => {
        render(<AgentGeneratorPage />);
        const textarea = screen.getByLabelText("Agent Description");
        expect(textarea).toHaveAttribute("rows", "7");
        expect(screen.getByText("Draft preview")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Review a pull request" }));
        expect((textarea as HTMLTextAreaElement).value).toContain("Review the patch");
        expect(apiJsonMock).not.toHaveBeenCalled();
    });

    it("keeps the brief visible and prevents duplicate runs while loading", async () => {
        apiJsonMock.mockImplementationOnce(() => new Promise(() => {}));
        render(<AgentGeneratorPage />);
        const text = screen.getByLabelText("Agent Description");
        fireEvent.change(text, { target: { value: "Build a support agent." } });
        fireEvent.click(screen.getByRole("button", { name: /Generate Agent/i }));
        expect(await screen.findByText("Writing agent instructions…")).toBeTruthy();
        expect(text).toBeDisabled();
        expect(text).toHaveValue("Build a support agent.");
        expect(screen.getByTitle("Generate Agent")).toBeDisabled();
    });

    it.each([
        ["empty", { system_prompt: "" }],
        ["missing", {}],
    ] as const)(
        "shows an error when generation succeeds but system_prompt is %s",
        async (_label, payload) => {
            apiJsonMock.mockResolvedValueOnce({
                example_code_requested: false,
                example_code_present: false,
                example_code_warning: null,
                ...payload,
            });

            render(<AgentGeneratorPage />);

            fireEvent.change(screen.getByLabelText("Agent Description"), {
                target: { value: "Build a code review agent." },
            });
            fireEvent.click(screen.getAllByTitle("Generate Agent")[0]!);

            expect(await screen.findByText("Agent generation failed")).toBeTruthy();
            expect(
                screen.getByText(
                    "The generator returned an empty or missing system prompt. Try generating again.",
                ),
            ).toBeTruthy();
            expect(screen.queryByText("System Prompt")).toBeNull();
            expect(screen.queryByRole("button", { name: "Copy Markdown" })).toBeNull();
            expect(screen.getByRole("button", { name: "Retry generation" })).toBeTruthy();
        },
    );

    it("shows a retryable error in the output panel when generation fails", async () => {
        apiJsonMock.mockRejectedValueOnce(new Error("The service is temporarily unavailable."));

        render(<AgentGeneratorPage />);

        fireEvent.change(screen.getByLabelText("Agent Description"), {
            target: { value: "Build a code review agent." },
        });
        fireEvent.click(screen.getAllByTitle("Generate Agent")[0]!);

        expect(await screen.findByText("Agent generation failed")).toBeTruthy();
        expect(screen.getByText("The service is temporarily unavailable.")).toBeTruthy();

        apiJsonMock.mockResolvedValueOnce({
            system_prompt: "# Reviewer",
            example_code_requested: false,
            example_code_present: false,
            example_code_warning: null,
        });
        fireEvent.click(screen.getByRole("button", { name: "Retry generation" }));

        await waitFor(() => expect(screen.getByRole("heading", { name: "Reviewer" })).toBeTruthy());
        expect(apiJsonMock).toHaveBeenCalledTimes(2);
    });

    it("treats timeout error markdown as an error, not an exportable previous result", async () => {
        apiJsonMock
            .mockResolvedValueOnce({
                system_prompt: "# Error\n\nFailed to generate agent: Agent generation timed out after 30s.",
                example_code_requested: false,
                example_code_present: false,
                example_code_warning: null,
            })
            .mockResolvedValueOnce(plainAgentResponse);

        render(<AgentGeneratorPage />);

        fireEvent.change(screen.getByLabelText("Agent Description"), {
            target: { value: "Summarize technical findings safely." },
        });
        fireEvent.click(screen.getAllByTitle("Generate Agent")[0]!);

        expect(await screen.findByText("Agent generation failed")).toBeTruthy();
        expect(screen.getByText("Agent generation timed out after 30s.")).toBeTruthy();
        expect(screen.queryByText("System Prompt")).toBeNull();
        expect(screen.queryByRole("button", { name: "Copy Markdown" })).toBeNull();
        expect(screen.queryByLabelText("Previous results")).toBeNull();
        expect(screen.getByRole("button", { name: "Retry generation" })).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Retry generation" }));
        await screen.findByRole("heading", { name: "Plain Agent" });
        expect(screen.getByRole("button", { name: "Copy Markdown" })).toBeTruthy();
        expect(screen.getByLabelText("Previous results")).toBeTruthy();
    });

    it("keeps example-code enabled after generation and preserves payload values", async () => {
        apiJsonMock.mockResolvedValueOnce({
            system_prompt: "# Swarm Agent",
            example_code_requested: true,
            example_code_present: true,
            example_code_warning: null,
        });

        render(<AgentGeneratorPage />);

        fireEvent.change(screen.getByLabelText("Agent Description"), {
            target: { value: "Build a collaborative agent." },
        });

        fireEvent.click(screen.getByText("Independent reviewer"));
        fireEvent.click(screen.getByText("Example code"));
        fireEvent.click(screen.getAllByTitle("Generate Agent")[0]!);

        await waitFor(() => expect(apiJsonMock).toHaveBeenCalledTimes(1));
        expect(JSON.parse(String(apiJsonMock.mock.calls[0]?.[1]?.body))).toEqual({
            engine: "local",
            description: "Build a collaborative agent.",
            multi_agent: true,
            include_example_code: true,
            enable_context_retrieval: false,
        });
        expect(
            screen.getByRole("switch", { name: "Include Example Code toggle" }).getAttribute("aria-checked"),
        ).toBe("true");
        expect(screen.getByText("With Example Code")).toBeTruthy();
    });

    it("shows a warning when example code is requested but missing", async () => {
        apiJsonMock.mockResolvedValueOnce({
            system_prompt: "# Text Only Agent",
            example_code_requested: true,
            example_code_present: false,
            example_code_warning:
                "Example Code was requested, but the generator returned a text-only prompt. You can still use this result or try generating again.",
        });

        render(<AgentGeneratorPage />);

        fireEvent.change(screen.getByLabelText("Agent Description"), {
            target: { value: "Build a collaborative agent." },
        });

        fireEvent.click(screen.getByText("Example code"));
        fireEvent.click(screen.getAllByTitle("Generate Agent")[0]!);

        expect(
            await screen.findByText(
                "Example Code was requested, but the generator returned a text-only prompt. You can still use this result or try generating again.",
            ),
        ).toBeTruthy();
        expect(screen.getByText("Example Code Missing")).toBeTruthy();
        expect(screen.getByRole("heading", { name: "Text Only Agent" })).toBeTruthy();
    });

    it("restores warning metadata when loading a previous result from history", async () => {
        apiJsonMock
            .mockResolvedValueOnce({
                system_prompt: "# Warning Agent",
                example_code_requested: true,
                example_code_present: false,
                example_code_warning:
                    "Example Code was requested, but the generator returned a text-only prompt. You can still use this result or try generating again.",
            })
            .mockResolvedValueOnce(plainAgentResponse);

        render(<AgentGeneratorPage />);

        fireEvent.change(screen.getByLabelText("Agent Description"), {
            target: { value: "Build a collaborative agent." },
        });
        fireEvent.click(screen.getByText("Example code"));
        fireEvent.click(screen.getAllByTitle("Generate Agent")[0]!);
        await screen.findByRole("heading", { name: "Warning Agent" });

        fireEvent.click(screen.getByText("Example code"));
        fireEvent.click(screen.getAllByTitle("Generate Agent")[0]!);
        await screen.findByRole("heading", { name: "Plain Agent" });
        expect(screen.queryByText("Example Code Missing")).toBeNull();

        fireEvent.change(screen.getByLabelText("Previous results"), {
            target: { value: "1" },
        });

        expect(await screen.findByText("Example Code Missing")).toBeTruthy();
        expect(screen.getByRole("heading", { name: "Warning Agent" })).toBeTruthy();
    });

    it("supports keyboard activation for the switch row", () => {
        render(<AgentGeneratorPage />);

        const multiAgentSwitch = screen.getByRole("switch", { name: "Multi-Agent Swarm toggle" });
        expect(multiAgentSwitch.tagName).toBe("BUTTON");
        expect(multiAgentSwitch.getAttribute("type")).toBe("button");
        expect(multiAgentSwitch.getAttribute("aria-checked")).toBe("false");

        multiAgentSwitch.focus();
        expect(document.activeElement).toBe(multiAgentSwitch);

        fireEvent.click(multiAgentSwitch);
        expect(multiAgentSwitch.getAttribute("aria-checked")).toBe("true");
    });
});
