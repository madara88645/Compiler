import { it, expect } from "vitest";
import { combineInput, splitRedacted, sensitiveDraft } from "./privacy";

it("uses only redacted text across all three layers", () => {
    const combined = combineInput("Ask [EMAIL_REDACTED]", "See [KEY_REDACTED]", "Confirm the path.");
    expect(splitRedacted(combined, true, true)).toEqual({
        prompt: "Ask [EMAIL_REDACTED]",
        context: "See [KEY_REDACTED]",
        skill: "Confirm the path.",
    });
    const repeated = combined + "\n\n## Skill\nExtra contents";
    expect(splitRedacted(repeated, true, true)).toEqual({ prompt: repeated, context: "", skill: "" });
    expect(splitRedacted("Masked", true, false)).toEqual({ prompt: "Masked", context: "", skill: "" });
});
it("avoids common secrets and identifiers in automatic storage", () => {
    for (const input of [
        "a@example.org",
        "API_KEY = 'sample_not_a_key'",
        "sk-proj-fake_input_for_tests",
        "password:passw0rd!",
    ])
        expect(sensitiveDraft(input)).toBe(true);
    expect(sensitiveDraft("Contact [EMAIL_REDACTED]")).toBe(false);
});
