import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import ExportPanel from "./ExportPanel";

const { apiFetch } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}));

const { push } = vi.hoisted(() => ({
  push: vi.fn(),
}));

vi.mock("@/config", async () => {
  const actual = await vi.importActual<typeof import("@/config")>("@/config");
  return {
    ...actual,
    apiFetch,
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

describe("Agent ExportPanel", () => {
  beforeEach(() => {
    apiFetch.mockReset();
    push.mockReset();
    apiFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        python_code: "print('hello')",
        yaml_config: null,
        code: "print('hello')",
        files: [],
      }),
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
    window.localStorage.clear();
    vi.stubGlobal("URL", {
      ...globalThis.URL,
      createObjectURL: vi.fn(() => "blob:export"),
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function spyOnAnchorClicks() {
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
    return { clickSpy, anchors };
  }

  test("labels exports as integration templates that require review", () => {
    render(<ExportPanel systemPrompt={"# Agent\n\n## Role\nTest"} isMultiAgent={false} />);

    expect(screen.getByText("integration template; review before use")).toBeInTheDocument();
    expect(screen.queryByText("executable agent target")).toBeNull();
  });

  test("exposes pressed state for the selected target and clears output mode tabs for the handoff target", async () => {
    render(<ExportPanel systemPrompt={"# Agent\n\n## Role\nTest"} isMultiAgent={false} />);

    fireEvent.click(screen.getByRole("button", { name: /export/i }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));

    const sdkButton = screen.getByRole("radio", { name: "Claude Agent SDK" });
    const projectPackButton = screen.getByRole("radio", { name: "Claude Project Pack" });
    const pythonButton = screen.getByRole("radio", { name: "Python" });
    const typeScriptButton = screen.getByRole("radio", { name: "TypeScript" });

    expect(sdkButton.getAttribute("aria-checked")).toBe("true");
    expect(projectPackButton.getAttribute("aria-checked")).toBe("false");
    expect(pythonButton.getAttribute("aria-checked")).toBe("true");
    expect(typeScriptButton.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(projectPackButton);

    expect(sdkButton.getAttribute("aria-checked")).toBe("false");
    expect(projectPackButton.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("radio", { name: "Python" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "TypeScript" })).toBeNull();

    // Selecting the handoff target must not trigger another export call.
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  test("Claude Project Pack hands off to Agent Packs instead of exporting inline", async () => {
    render(<ExportPanel systemPrompt={"# Agent\n\n## Role\nTest"} isMultiAgent={false} />);

    fireEvent.click(screen.getByRole("button", { name: /export/i }));
    fireEvent.click(screen.getByRole("radio", { name: "Claude Project Pack" }));

    const handoffButton = await screen.findByRole("button", { name: /continue in agent packs/i });
    fireEvent.click(handoffButton);

    expect(window.localStorage.getItem("promptc_agent_pack_goal")).toBe("# Agent\n\n## Role\nTest");
    expect(push).toHaveBeenCalledWith("/agent-packs");
    // Still only the initial (Claude Agent SDK) export call — no duplicate export request.
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  test("requests the TypeScript Claude Agent SDK export when TypeScript tab is selected", async () => {
    render(<ExportPanel systemPrompt={"# Agent\n\n## Role\nTest"} isMultiAgent={false} />);

    fireEvent.click(screen.getByRole("button", { name: /export/i }));
    fireEvent.click(screen.getByRole("radio", { name: "TypeScript" }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    const [, options] = apiFetch.mock.calls.at(-1)!;
    expect(JSON.parse(options.body).format).toBe("claude-agent-sdk-ts");
  });

  test("shows the destination file path for a single-file export result", async () => {
    apiFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        python_code: null,
        yaml_config: null,
        code: "# Agent\n\nRole: Test",
        files: [{ path: ".claude/agents/test-agent.md", content: "# Agent\n\nRole: Test" }],
      }),
    });

    render(<ExportPanel systemPrompt={"# Agent\n\n## Role\nTest"} isMultiAgent={false} />);

    fireEvent.click(screen.getByRole("button", { name: /export/i }));
    fireEvent.click(screen.getByRole("radio", { name: "Claude Subagent" }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalled());

    expect(await screen.findByText(".claude/agents/test-agent.md")).toBeInTheDocument();
  });

  test("announces copy success via sr-only live region, not the copy button", async () => {
    render(<ExportPanel systemPrompt={"# Agent\n\n## Role\nTest"} isMultiAgent={false} />);

    fireEvent.click(screen.getByRole("button", { name: /export/i }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));

    const copyButton = screen.getByRole("button", { name: "Copy code" });
    expect(copyButton.getAttribute("aria-live")).toBeNull();

    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith("print('hello')");
    });

    const liveRegion = copyButton.querySelector(".sr-only");
    expect(liveRegion).not.toBeNull();
    expect(liveRegion?.getAttribute("aria-live")).toBe("polite");
    expect(liveRegion).toHaveTextContent("Copied to clipboard");
    expect(copyButton.getAttribute("aria-label")).toBe("Copied to clipboard");
  });

  test("downloads the current single-file export as a blob named after its format", async () => {
    const { clickSpy, anchors } = spyOnAnchorClicks();

    render(<ExportPanel systemPrompt={"# Agent\n\n## Role\nTest"} isMultiAgent={false} />);
    fireEvent.click(screen.getByRole("button", { name: /export/i }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));

    // No zip button for a single-file (in this case zero bundled files) result.
    expect(screen.queryByRole("button", { name: "Download .zip" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Download file" }));

    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(anchors[anchors.length - 1].download).toBe("claude-agent-sdk-py.py");
  });

  test("shows a working zip download only when the export produced multiple files", async () => {
    apiFetch.mockImplementation(async (_url: string, options: { body: string }) => {
      const body = JSON.parse(options.body);
      if (body.format === "claude-subagent") {
        return {
          ok: true,
          json: async () => ({
            python_code: null,
            yaml_config: null,
            code: "---\nname: agent\n---\nSystem prompt",
            files: [
              { path: ".claude/agents/agent.md", content: "---\nname: agent\n---\nSystem prompt" },
              { path: ".claude/agents/README.md", content: "Drop this subagent into your repo." },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          python_code: "print('hello')",
          yaml_config: null,
          code: "print('hello')",
          files: [],
        }),
      };
    });

    const { clickSpy, anchors } = spyOnAnchorClicks();

    render(<ExportPanel systemPrompt={"# Agent\n\n## Role\nTest"} isMultiAgent={false} />);
    fireEvent.click(screen.getByRole("button", { name: /export/i }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("radio", { name: "Claude Subagent" }));
    await screen.findByRole("button", { name: "Download .zip" });

    fireEvent.click(screen.getByRole("button", { name: "Download .zip" }));

    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(anchors[anchors.length - 1].download).toBe("claude-subagent-export.zip");
  });

  test("shows a friendly message for a failed export and retries via the retry button", async () => {
    apiFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    render(<ExportPanel systemPrompt={"# Agent\n\n## Role\nTest"} isMultiAgent={false} />);
    fireEvent.click(screen.getByRole("button", { name: /export/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "The service is temporarily unavailable or still waking up. Please retry in a few seconds.",
    );
    expect(alert).not.toHaveTextContent("Failed to fetch");

    apiFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        python_code: "print('hello')",
        yaml_config: null,
        code: "print('hello')",
        files: [],
      }),
    });

    fireEvent.click(screen.getByRole("button", { name: /retry export/i }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("print('hello')")).toBeInTheDocument();
  });
});
