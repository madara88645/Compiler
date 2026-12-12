import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/lib/i18n/Language";
import { example } from "@/lib/lab/example";
import Sidebar from "../components/Sidebar";
import Lab from "./page";

vi.mock("next/navigation", () => ({
    usePathname: () => "/lab",
    useRouter: () => ({ push: vi.fn() }),
}));

const app = (
    <LanguageProvider>
        <Sidebar />
        <Lab />
    </LanguageProvider>
);

beforeEach(() => {
    history.replaceState(null, "", "/lab");
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json({ enabled: false, models: [] })),
    );
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.lang = "en";
    history.replaceState(null, "", "/");
});

it("localizes the sample and remembers the choice across page loads", async () => {
    const { unmount } = render(app);
    expect(screen.getByLabelText("Prompt text")).toHaveValue(example().prompt);
    await waitFor(() => expect(document.documentElement.lang).toBe("en"));
    fireEvent.change(screen.getByLabelText("Interface language"), { target: { value: "tr" } });
    expect(await screen.findByLabelText("Prompt metni")).toHaveValue(example("tr").prompt);
    expect(document.documentElement.lang).toBe("tr");
    expect(localStorage.getItem("compiler.language")).toBe("tr");
    expect(screen.getByText("Örnek veriler")).toBeVisible();
    unmount();
    render(app);
    expect(await screen.findByLabelText("Arayüz dili")).toHaveValue("tr");
    expect(screen.getByLabelText("Prompt metni")).toHaveValue(example("tr").prompt);
});

it("keeps the text of a real task and recorded reply when changing languages", async () => {
    history.replaceState(null, "", "/lab?task=meeting-notes&lang=tr");
    render(app);
    const prompt = "Review my draft • Yalnızca kontrol et";
    const reply = "AT-42 — Ece";
    const field = await screen.findByLabelText<HTMLTextAreaElement>("Prompt metni");
    expect(field.value).toContain("Toplantı notlarını");
    expect(localStorage.getItem("compiler.language")).toBeNull();
    fireEvent.change(field, { target: { value: prompt } });
    fireEvent.click(screen.getByRole("button", { name: "Yanıtları kaydet" }));
    fireEvent.change(screen.getByLabelText("Ajan çıktısı"), { target: { value: reply } });
    fireEvent.change(screen.getByLabelText("Arayüz dili"), { target: { value: "en" } });
    expect(await screen.findByLabelText("Agent output")).toHaveValue(reply);
    expect(screen.getByLabelText("Prompt text")).toHaveValue(prompt);
    expect(document.documentElement.lang).toBe("en");
    expect(localStorage.getItem("compiler.language")).toBe("en");
    expect(location.search).toBe("?task=meeting-notes&lang=en");
    expect(vi.mocked(fetch).mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(
        true,
    );
});
