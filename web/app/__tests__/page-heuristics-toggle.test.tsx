import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Home from "../page";

const runCompileMock = vi.fn();
const useCompilerMock = vi.fn();
const useContextManagerMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("../hooks/useCompiler", () => ({
  useCompiler: () => useCompilerMock(),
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

describe("Rules only switch", () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ enabled: false, compiler: true })));
    runCompileMock.mockReset();
    useCompilerMock.mockReturnValue({
      loading: false,
      result: null,
      status: "Ready",
      lastError: null,
      securityFindings: [],
      redactedText: "",
      runCompile: runCompileMock,
      retry: vi.fn(),
      resolveSecurityDecision: vi.fn(),
      cancelSecurityReview: vi.fn(),
    });
    useContextManagerMock.mockReturnValue({
      indexStats: null,
      contextAttached: false,
      contextSource: "none",
      attachContext: vi.fn(),
      detachContext: vi.fn(),
    });
  });

  it("flags potential credit use for the server default even when live trials are disabled", async () => {
    render(<Home />);

    const toggle = screen.getByRole("switch", { name: "Rules only" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await screen.findByText("OpenRouter · may use credits");
    expect(toggle).toHaveAccessibleDescription("OpenRouter · may use credits");
  });

  it("switches to the heuristic engine", () => {
    render(<Home />);

    const toggle = screen.getByRole("switch", { name: "Rules only" });
    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(toggle).toHaveAccessibleDescription("No model call");
  });

  it("restores the saved no-model preference when cloud compilation is available", async () => {
    localStorage.setItem("promptc_heuristics_only", "true");
    render(<Home />);
    await screen.findByText("No model call");
    expect(screen.getByRole("switch", { name: "Rules only" })).toHaveAttribute("aria-checked", "true");
  });

  it("disables Conservative mode once the heuristic engine is active", () => {
    render(<Home />);

    fireEvent.click(screen.getByRole("switch", { name: "Rules only" }));

    const conservativeToggle = screen.getByRole("switch", { name: "Conservative mode ON" });
    expect(conservativeToggle).toBeDisabled();
  });

  it("passes the heuristic engine choice through to the compile call", () => {
    render(<Home />);

    fireEvent.click(screen.getByRole("switch", { name: "Rules only" }));

    fireEvent.change(screen.getByLabelText("Describe what you want compiled"), {
      target: { value: "Summarize this incident report." },
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Compile Prompt/i })[0]);

    expect(runCompileMock).toHaveBeenCalledWith(
      "Summarize this incident report.",
      "conservative",
      false,
      false,
    );
  });
});
