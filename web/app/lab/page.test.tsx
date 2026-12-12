import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compilePrompt } from "@/lib/api/promptc";
import { readRecords } from "@/lib/lab/records";
import { report, trials } from "@/lib/lab/experiment";
import { compilerTask, example } from "@/lib/lab/example";
import { DEFAULT_WEB_MODEL, getBenchmarkModelById } from "../benchmark/modelCatalog";
import { estimateBatch } from "./BatchEstimate";
import { inputBreakdown } from "./InputBreakdown";
import LabPage from "./page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api/promptc", () => ({ compilePrompt: vi.fn() }));

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const change = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Agent Lab", () => {
    beforeEach(() => {
        history.replaceState(null, "", "/lab");
        localStorage.clear();
        sessionStorage.clear();
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => json({ enabled: false })),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        localStorage.clear();
        history.replaceState(null, "", "/");
    });

    it.each([
        ["meeting-notes", "meeting notes", "AT-42", "Meeting follow-up"],
        ["mobile-menu", "menu stays open", "Sidebar.tsx", "Interface review"],
        ["meeting-notes&lang=tr", "Toplantı notlarını", "AT-42", "Toplantı takibi"],
        ["mobile-menu&lang=tr", "menü açık kalıyor", "Sidebar.tsx", "Arayüz kontrolü"],
    ])(
        "opens the %s practice task without sample scores or model calls",
        async (task, prompt, fact, skill) => {
            history.replaceState(null, "", "/lab?task=" + task);
            render(<LabPage />);
            expect(await screen.findByText("0 / 4 scored")).toBeVisible();
            expect(screen.queryByText("Sample data")).toBeNull();
            expect(screen.getByLabelText<HTMLTextAreaElement>("Prompt text").value).toContain(prompt);
            click("Context 1");
            expect(screen.getByLabelText<HTMLTextAreaElement>("Context text").value).toContain(fact);
            click("Skills 1");
            expect(screen.getByLabelText("Skill name")).toHaveValue(skill);
            expect(
                vi.mocked(fetch).mock.calls.every(([, init]) => !init?.method || init.method === "GET"),
            ).toBe(true);
            expect(compilePrompt).not.toHaveBeenCalled();
        },
    );

    it("offers both languages for starter tasks without guessing from the current prompt", () => {
        render(<LabPage />);
        click("Guide");
        expect(screen.getByRole("link", { name: "Mobile menu fix plan" })).toHaveAttribute(
            "href",
            "/lab?task=mobile-menu&lang=en",
        );
        click("Türkçe");
        expect(screen.getByRole("link", { name: "Mobil menü için düzeltme planı" })).toHaveAttribute(
            "href",
            "/lab?task=mobile-menu&lang=tr",
        );
        click("Derleyici görevini aç");
        expect(screen.getByLabelText<HTMLTextAreaElement>("Prompt text").value).toContain("Türkçe");
        click("Guide");
        expect(screen.getByText("How to compare agents")).toBeVisible();
    });

    it("opens the English task unscored and waits for each manual check before saving a result", async () => {
        history.replaceState(null, "", "/lab?task=compiler");
        render(<LabPage />);
        expect(await screen.findByText("0 / 8 scored")).toBeVisible();
        expect(screen.queryByText("Sample data")).toBeNull();
        expect(screen.getByText("Estimated input tokens")).toBeVisible();
        expect(screen.getByRole("button", { name: "Show chart" })).toBeDisabled();
        expect(screen.queryByText("100%")).toBeNull();
        click("Guide");
        expect(screen.getByText("How to compare agents")).toBeVisible();
        click("Türkçe");
        expect(screen.getByText("Ajanlar nasıl karşılaştırılır?")).toBeVisible();
        click("English");
        click("Close dialog");
        click("Record outputs");
        change("Agent output", "8080 and 3000");
        const manual = screen.getAllByRole("button", { name: "Pass" });
        expect(manual).toHaveLength(4);
        manual.slice(0, 3).forEach((button) => fireEvent.click(button));
        expect(screen.getByText("Pending")).toBeInTheDocument();
        fireEvent.click(manual[3]);
        click("Close dialog");
        expect(screen.getByText("1 / 8 scored")).toBeVisible();
        click("Save");
        expect(readRecords()[0]).toMatchObject({
            kind: "run",
            payload: {
                input: compilerTask(),
                observations: { "a0.raw.1": { source: "recorded", output: "8080 and 3000" } },
            },
        });
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch).toHaveBeenCalledWith("/benchmark/lab/status", expect.anything());
    });

    it("keeps recorded replies when an earlier prompt compilation finishes late", async () => {
        type Compiled = Awaited<ReturnType<typeof compilePrompt>>;
        const pending = Promise.withResolvers<Compiled>();
        vi.mocked(compilePrompt).mockReturnValueOnce(pending.promise);
        const confirm = vi.fn(() => false);
        vi.stubGlobal("confirm", confirm);
        render(<LabPage />);
        click("Use setup");
        fireEvent.click(screen.getByText("Compare a revised prompt"));
        click("Compile without AI");
        click("Record outputs");
        change("Agent output", "offline search");
        click("Close dialog");
        await act(async () => {
            pending.resolve({ expanded_prompt: "a revision" } as Compiled);
            await pending.promise;
        });
        expect(confirm).toHaveBeenCalledOnce();
        expect(screen.getByText("1 / 8 scored")).toBeVisible();
        expect(screen.getByLabelText("Compiled variant")).toHaveValue("");
    });

    it("keeps blind decisions with the right reply without displaying target or treatment", async () => {
        render(<LabPage />);
        click("Compiler task");
        click("Record outputs");
        change("Agent output", "First response body");
        change("Choose a trial", "a1.raw.1");
        change("Agent output", "Second response body");
        click("Close dialog");
        click("Blind review");
        const dialog = screen.getByRole("dialog");
        expect(dialog).not.toHaveTextContent(/Claude Code|Codex|Prompt only|Context \+ skills/);
        const first = within(dialog).getByText(/response body/).textContent;
        const pass = within(dialog).getAllByRole("button", { name: "Pass" })[0];
        fireEvent.click(pass);
        expect(pass).toHaveAttribute("aria-pressed", "true");
        fireEvent.click(pass);
        expect(pass).toHaveAttribute("aria-pressed", "false");
        fireEvent.click(pass);
        click("Next response");
        const second = within(dialog).getByText(/response body/).textContent;
        expect(first).not.toBe(second);
        fireEvent.click(within(dialog).getAllByRole("button", { name: "Fail" })[0]);
        click("Show results");
        click("Save");
        const [saved] = readRecords();
        if (saved.kind !== "run") throw Error("Expected experiment");
        const ratings = Object.values(saved.payload.observations);
        expect(ratings.find((o) => o.output === first)?.decisions).toEqual({ 2: true });
        expect(ratings.find((o) => o.output === second)?.decisions).toEqual({ 2: false });
    });

    it("requires confirmation, stops at the first failure and resumes with only remaining calls", async () => {
        const calls: string[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: RequestInit) => {
                if (url.endsWith("/status")) return json({ enabled: true });
                const body = JSON.parse(String(init?.body));
                calls.push(body.prompt);
                if (calls.length === 2) return json({ detail: "Unavailable" }, 502);
                return json({ model: body.model, output: "offline search" });
            }),
        );
        render(<LabPage />);
        click("Use setup");
        click("Live models");
        const run = await screen.findByRole("button", { name: "Run 4 calls" });
        await waitFor(() => expect(run).toBeEnabled());
        fireEvent.click(run);
        expect(screen.getByText(/Estimated USD/)).toBeInTheDocument();
        change("Calls in this batch", "2");
        expect(calls).toHaveLength(0);
        click("Send 2 requests");
        expect(await screen.findByRole("alert")).toHaveTextContent(/Batch paused/);
        expect(calls).toHaveLength(2);
        expect(screen.getByText("1 / 4 scored")).toBeVisible();
        click("Run 3 calls");
        change("Calls in this batch", "1");
        click("Send 1 request");
        expect(await screen.findByText("2 / 4 scored")).toBeVisible();
        expect(calls).toHaveLength(3);
        expect(calls[2]).toBe(calls[1]);
        expect(calls[2]).not.toBe(calls[0]);
    });

    it("accounts for revised prompts, boundaries, excerpts and native or inline skills", () => {
        for (const nativeSkills of [true, false]) {
            const input = {
                ...compilerTask(),
                compiled: "Short revision",
                boundaries: "Do not edit.",
                sweep: true,
                nativeSkills,
            };
            const rows = report(input, {})[0].rows;
            const parts = inputBreakdown(rows);
            expect(parts.map((p) => p.parts.reduce((a, b) => a + b))).toEqual(rows.map((r) => r.estimate));
            expect(parts.every((p) => p.parts.every((n) => n >= 0))).toBe(true);
            expect(parts.find((p) => p.id === "skills")?.parts[1]).toBe(0);
            expect(parts.find((p) => p.id === "excerptFull")?.parts[1]).toBeLessThan(
                parts.find((p) => p.id === "full")!.parts[1],
            );
            expect(parts.find((p) => p.id === "full")?.parts[0]).toBe(
                parts.find((p) => p.id === "compiled")!.total,
            );
        }
    });
    it("prices only the selected trials and leaves unknown models unpriced", () => {
        const list = trials({ ...example(), agents: [DEFAULT_WEB_MODEL, "retired"] });
        const [first, second] = estimateBatch(list.slice(0, 3));
        expect(first.calls).toBe(2);
        const model = getBenchmarkModelById(DEFAULT_WEB_MODEL)!;
        expect(first.usd).toBeCloseTo(
            (first.input * model.inputRatePerMillion + 2400 * model.outputRatePerMillion) / 1_000_000,
            10,
        );
        expect(second).toMatchObject({ id: "retired", calls: 1, usd: null });
    });
});
