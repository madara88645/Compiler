import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import AgentPacksPage from "./page";

const { apiJson } = vi.hoisted(() => ({
    apiJson: vi.fn(),
}));

vi.mock("@/config", () => ({
    apiJson,
    buildGeneratorApiHeaders: (headers: HeadersInit = {}) => headers,
    describeRequestError: (error: unknown) =>
        error instanceof Error && error.message === "Failed to fetch"
            ? "The service is temporarily unavailable or still waking up. Please retry in a few seconds."
            : error instanceof Error
              ? error.message
              : "Connection failed.",
}));

vi.mock("../lib/showError", () => ({
    showError: vi.fn(),
}));

describe("Agent Packs page", () => {
    beforeEach(() => {
        apiJson.mockReset();
        apiJson.mockResolvedValue({
            provider: "claude",
            pack_type: "pr-reviewer",
            download_name: "saas-pr-reviewer-claude",
            preview_order: ["claude_md", "agents", "workflow"],
            files: [
                { path: "CLAUDE.md", content: "# Claude PR Reviewer Memory", kind: "claude_md" },
                { path: ".claude/agents/pr-reviewer.md", content: "review agent", kind: "agents" },
                { path: ".github/workflows/claude.yml", content: "name: Claude", kind: "workflow" },
            ],
        });
        Object.defineProperty(globalThis.navigator, "clipboard", {
            configurable: true,
            value: {
                writeText: vi.fn().mockResolvedValue(undefined),
            },
        });
        vi.stubGlobal("URL", {
            ...globalThis.URL,
            createObjectURL: vi.fn(() => "blob:preview"),
            revokeObjectURL: vi.fn(),
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test("surfaces a single, calm beta caveat", () => {
        render(<AgentPacksPage />);

        expect(screen.getAllByText("Beta")).toHaveLength(1);
        expect(screen.queryByText("Experimental Feature")).toBeNull();
        expect(screen.queryByText("API Key (Optional)")).toBeNull();
    });

    test("submits the selected pack type and renders grouped preview output", async () => {
        render(<AgentPacksPage />);

        fireEvent.click(screen.getByRole("radio", { name: /PR Reviewer/i }));
        fireEvent.change(screen.getByLabelText("What should Claude do?"), {
            target: { value: "Review pull requests for secret leaks and missing tests." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /generate claude pack/i })[0]);

        await waitFor(() => expect(apiJson).toHaveBeenCalledTimes(1));
        const [path, options] = apiJson.mock.calls[0];
        expect(path).toBe("/agent-packs/claude");
        expect(JSON.parse(options.body)).toMatchObject({ pack_type: "pr-reviewer", engine: "local" });
        expect(JSON.parse(options.body)).not.toHaveProperty("model");

        expect(await screen.findByText("Pack Preview")).toBeTruthy();
        expect(screen.getByRole("heading", { name: "Install & review checklist" })).toBeTruthy();
        expect(screen.getByText("Review before use")).toBeTruthy();
        expect(screen.getByRole("button", { name: "CLAUDE.md" })).toBeTruthy();
        expect(screen.getByRole("button", { name: ".claude" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "agents" })).toBeTruthy();
    });

    test("renders pack-specific checklist guidance for project-pack output", async () => {
        apiJson.mockResolvedValueOnce({
            provider: "claude",
            pack_type: "project-pack",
            download_name: "saas-project-pack-claude",
            preview_order: ["claude_md", "settings", "workflow"],
            files: [
                { path: "CLAUDE.md", content: "# Memory", kind: "claude_md" },
                { path: ".claude/settings.json", content: "{}", kind: "settings" },
                { path: ".github/workflows/claude.yml", content: "name: Claude", kind: "workflow" },
            ],
        });

        render(<AgentPacksPage />);

        fireEvent.change(screen.getByLabelText("What should Claude do?"), {
            target: { value: "Bootstrap a full Claude project pack." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /generate claude pack/i })[0]);

        expect(await screen.findByText("Install & review checklist")).toBeTruthy();
        expect(screen.getByText(/Merge \.claude\/settings\.json carefully/i)).toBeTruthy();
        expect(screen.getByText(/GitHub workflow YAML permissions/i)).toBeTruthy();
    });

    test("downloads a zip built from the in-state manifest", async () => {
        const clickSpy = vi.fn();
        const anchors: HTMLAnchorElement[] = [];
        const originalCreateElement = document.createElement.bind(document);
        vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
            const element = originalCreateElement(tagName);
            if (tagName.toLowerCase() === "a") {
                Object.defineProperty(element, "click", { configurable: true, value: clickSpy });
                anchors.push(element as HTMLAnchorElement);
            }
            return element;
        });

        render(<AgentPacksPage />);
        fireEvent.change(screen.getByLabelText("What should Claude do?"), {
            target: { value: "Create a full project pack." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /generate claude pack/i })[0]);

        await screen.findByText("Pack Preview");
        fireEvent.click(screen.getByRole("button", { name: /download pack/i }));

        // Built client-side: a blob URL is created and the anchor is clicked, no server call.
        expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
        expect(clickSpy).toHaveBeenCalledTimes(1);
        expect(anchors[anchors.length - 1].download).toBe("saas-pr-reviewer-claude.zip");
        expect(await screen.findByText("Downloaded")).toBeTruthy();
        await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview"));
    });

    test("falls back to agent-pack.zip when the manifest has no download_name", async () => {
        apiJson.mockResolvedValueOnce({
            provider: "claude",
            pack_type: "pr-reviewer",
            download_name: "",
            preview_order: ["claude_md"],
            files: [{ path: "CLAUDE.md", content: "x", kind: "claude_md" }],
        });
        const clickSpy = vi.fn();
        const anchors: HTMLAnchorElement[] = [];
        const originalCreateElement = document.createElement.bind(document);
        vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
            const element = originalCreateElement(tagName);
            if (tagName.toLowerCase() === "a") {
                Object.defineProperty(element, "click", { configurable: true, value: clickSpy });
                anchors.push(element as HTMLAnchorElement);
            }
            return element;
        });

        render(<AgentPacksPage />);
        fireEvent.change(screen.getByLabelText("What should Claude do?"), {
            target: { value: "x" },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /generate claude pack/i })[0]);

        await screen.findByText("Pack Preview");
        fireEvent.click(screen.getByRole("button", { name: /download pack/i }));

        expect(anchors[anchors.length - 1].download).toBe("agent-pack.zip");
    });

    test("does not download when the manifest has no files", async () => {
        apiJson.mockResolvedValueOnce({
            provider: "claude",
            pack_type: "pr-reviewer",
            download_name: "empty",
            preview_order: [],
            files: [],
        });
        const clickSpy = vi.fn();
        const originalCreateElement = document.createElement.bind(document);
        vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
            const element = originalCreateElement(tagName);
            if (tagName.toLowerCase() === "a") {
                Object.defineProperty(element, "click", { configurable: true, value: clickSpy });
            }
            return element;
        });

        render(<AgentPacksPage />);
        fireEvent.change(screen.getByLabelText("What should Claude do?"), {
            target: { value: "x" },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /generate claude pack/i })[0]);

        await screen.findByText("Pack Preview");
        fireEvent.click(screen.getByRole("button", { name: /download pack/i }));

        expect(URL.createObjectURL).not.toHaveBeenCalled();
        expect(clickSpy).not.toHaveBeenCalled();
    });

    test("shows a normalized network error when generation fails to fetch", async () => {
        apiJson.mockRejectedValueOnce(new Error("Failed to fetch"));

        render(<AgentPacksPage />);

        fireEvent.change(screen.getByLabelText("What should Claude do?"), {
            target: { value: "Create a full project pack." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /generate claude pack/i })[0]);

        expect(
            await screen.findByText(
                "The service is temporarily unavailable or still waking up. Please retry in a few seconds.",
            ),
        ).toBeTruthy();
    });

    test("keeps the goal textarea wired to its visible label and helper text", () => {
        render(<AgentPacksPage />);

        const goalField = screen.getByLabelText("What should Claude do?");
        expect(goalField).toHaveAttribute("aria-labelledby", "agent-pack-goal-label");
        expect(goalField).toHaveAttribute("aria-describedby", "agent-pack-goal-help");
        expect(goalField).not.toHaveAttribute("aria-label");
    });

    test("explains the Project Type and Stack fields for first-time users", () => {
        render(<AgentPacksPage />);

        // Both fields are properly labelled (and therefore focusable by label click).
        expect(screen.getByLabelText("Project Type")).toBeTruthy();
        expect(screen.getByLabelText("Stack")).toBeTruthy();

        // Inline guidance text is present for first-time users.
        expect(screen.getByText(/shapes the tone and sensible defaults/i)).toBeTruthy();
        expect(screen.getByText(/so the generated files match your setup/i)).toBeTruthy();
    });

    test("closing the preview clears the pack, checklist, and checked state", async () => {
        render(<AgentPacksPage />);

        fireEvent.change(screen.getByLabelText("What should Claude do?"), {
            target: { value: "Create a full project pack." },
        });
        fireEvent.click(screen.getAllByRole("button", { name: /generate claude pack/i })[0]);

        expect(await screen.findByText("Pack Preview")).toBeTruthy();
        expect(screen.getByRole("button", { name: "CLAUDE.md" })).toBeTruthy();

        // Tick a checklist item.
        const firstCheckbox = screen.getAllByRole("checkbox")[0];
        fireEvent.click(firstCheckbox);
        const totalBefore = screen.getAllByRole("checkbox").length;
        expect(screen.getByText(`1/${totalBefore} done`)).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: /close pack preview/i }));

        // The preview, checklist, and file tree are gone; the empty state returns.
        await waitFor(() => expect(screen.queryByText("Pack Preview")).toBeNull());
        expect(screen.queryByRole("heading", { name: "Install & review checklist" })).toBeNull();
        expect(screen.queryByRole("button", { name: "CLAUDE.md" })).toBeNull();
        expect(screen.getByText("Review before installing")).toBeTruthy();

        // Regenerating starts the checklist progress from zero.
        fireEvent.click(screen.getAllByRole("button", { name: /generate claude pack/i })[0]);
        await screen.findByText("Pack Preview");
        const totalAfter = screen.getAllByRole("checkbox").length;
        expect(screen.getByText(`0/${totalAfter} done`)).toBeTruthy();
    });
});
