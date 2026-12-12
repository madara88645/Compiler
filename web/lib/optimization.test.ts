import { describe, it, expect } from "vitest";
import { BENCHMARK_MODELS } from "@/app/benchmark/modelCatalog";
import { compress, counterFor, optimizeInBrowser, sharedPrefix } from "./optimization";

describe("conservative browser optimizer", () => {
    it("preserves code, frontmatter, comments, commands, constraints and protected spans exactly", () => {
        const raw = [
            "---",
            "description: Please  review with me",
            "---",
            "~~~ts",
            "Please  summarize",
            "~~~",
            "<!--",
            "Please  summarize",
            "-->",
            "Do not  change tabs.",
            "Yalnızca  bu dosyayı incele.",
            "Exactly  4 files.",
            "{{project}}   @owner",
            "npm run  check",
            "  Indented  block",
            "End  spaces  ",
        ].join("\r\n");
        expect(compress(raw).output).toBe(raw);
    });
    it("only trims an optional greeting or a full repeated line of prose", () => {
        const sentence = "Please summarize the attached notes.";
        expect(compress(sentence + "\n" + sentence).output).toBe("summarize the attached notes.\n");
        expect(compress(sentence + "\n" + sentence, false).output).toBe(sentence + "\n" + sentence);
        expect(compress("Please do not change this.").output).toBe("Please do not change this.");
    });
    it("counts text including special tokens and labels non-GPT estimates", async () => {
        const exact = await counterFor();
        expect(exact.method).toContain("o200k_base");
        expect(exact.count("hello <|endoftext|>")).toBeGreaterThan(1);
        const fallback = await counterFor(BENCHMARK_MODELS.find((m) => m.tokenizer !== "GPT"));
        expect(fallback.method).toContain("approximate");
        expect(fallback.count("")).toBe(0);
    });
    it("does not truncate a tight budget and preserves UTF-16 prefix boundaries", async () => {
        const original = "Never change the project {{project}} or trim to 1 token.";
        const { stats } = await optimizeInBrowser(original, 1, true);
        expect(stats.text).toBe(original);
        expect(stats.warnings.join(" ")).toContain("exceeds");
        expect(sharedPrefix("abc😀", "abc🙂")).toBe("abc");
        expect(sharedPrefix("abc😀a", "abc😀b")).toBe("abc😀");
    });
});
