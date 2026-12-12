import { afterEach, describe, expect, it, vi } from "vitest";
import { STARTERS } from "../authoring";
import { initialLanguage, languages, saveLanguage } from "./locale";
import { translator } from "./messages";
import turkish from "./tr";

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    history.replaceState(null, "", "/");
    localStorage.clear();
});

describe("interface language", () => {
    it("uses English on the server and a fresh Turkish browser", () => {
        vi.spyOn(navigator, "language", "get").mockReturnValue("tr-TR");
        expect(Object.keys(languages)).toEqual(["en", "tr"]);
        expect(initialLanguage()).toBe("en");
        vi.stubGlobal("window", undefined);
        expect(initialLanguage()).toBe("en");
    });

    it("ignores invalid locales, respects a shared link and keeps the saved choice separate", () => {
        localStorage.setItem("compiler.language", "invalid");
        history.replaceState(null, "", "/lab?task=compiler&lang=invalid");
        expect(initialLanguage()).toBe("en");
        localStorage.setItem("compiler.language", "tr");
        expect(initialLanguage()).toBe("tr");
        history.replaceState({ key: 42 }, "", "/lab?task=compiler&lang=en#example");
        expect(initialLanguage()).toBe("en");
        expect(localStorage.getItem("compiler.language")).toBe("tr");
        saveLanguage("tr");
        expect(location.search).toBe("?task=compiler&lang=tr");
        expect(location.hash).toBe("#example");
        expect(history.state).toEqual({ key: 42 });
    });

    it("supports private browsing without local storage or a writable history", () => {
        vi.stubGlobal("localStorage", {
            getItem() {
                throw new Error("unavailable");
            },
            setItem() {
                throw new Error("unavailable");
            },
        });
        history.replaceState(null, "", "/lab?task=meeting-notes");
        expect(initialLanguage()).toBe("en");
        saveLanguage("tr");
        expect(location.search).toBe("?task=meeting-notes&lang=tr");
        expect(initialLanguage()).toBe("tr");
        vi.spyOn(history, "replaceState").mockImplementation(() => {
            throw new Error("restricted");
        });
        expect(() => saveLanguage("en")).not.toThrow();
    });
});

describe("UI copy", () => {
    it("falls back to English and interpolates data literally, including dollar signs and braces", () => {
        const msg = translator(turkish);
        expect(msg("Missing {count} {unknown}", { count: 3 })).toBe("Missing 3 {unknown}");
        expect(msg("constructor")).toBe("constructor");
        expect(msg("Downloaded {file}", { file: "$&{count}.json", count: 0 })).toBe(
            "$&{count}.json indirildi",
        );
    });

    it("keeps every named placeholder in the Turkish catalog", () => {
        const keys = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
        for (const [source, target] of Object.entries(turkish)) {
            expect(target.trim(), source).not.toBe("");
            expect(keys(target), source).toEqual(keys(source));
        }
    });

    it("offers each generator example in English first and in Turkish on request", () => {
        const msg = translator(turkish);
        for (const { label, task } of STARTERS) {
            expect(task).not.toMatch(/[şğüıİöç]/i);
            expect(msg(label)).not.toBe(label);
            expect(msg(task)).not.toBe(task);
        }
    });
});
