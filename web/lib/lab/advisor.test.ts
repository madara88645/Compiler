import { describe, expect, it } from "vitest";
import { manualDraft, starterChecks } from "./advisor";
import { checksFor } from "./experiment";

describe("reviewable suggestions", () => {
    it("uses the task language and offers only manual checks", () => {
        expect(starterChecks("")).toBe("");
        const checks = starterChecks("Sadece README.md dosyasını değiştir. Mobil arayüzü kontrol et.");
        expect(checks).toContain("README.md");
        expect(checks).toContain("Mobil ve masaüstü");
        expect(checksFor(checks).every((c) => c.kind === "manual")).toBe(true);
        expect(starterChecks("Improve the CSS and include a regression test.")).toContain("test command");
    });
    it("requires human evidence even when the proposed check looks like a literal", () => {
        expect(manualDraft("1. Run test\n- Run test\n? Check docs\n!new command")).toBe(
            "? Run test\n? Check docs\n? !new command",
        );
        expect(manualDraft("x".repeat(251))).toBe("");
        expect(manualDraft("test\n".repeat(13))).toBe("");
    });
});
