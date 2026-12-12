/** A conservative autosave filter. The server also performs its own scan. */
export function sensitiveDraft(text: string) {
    return /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-|gh[pousr]_|github_pat_)[a-z0-9_-]{16,}|(?:api[_-]?key|access[_-]?token|secret(?:[_-]?key)?|password|bearer)\s*[:= ]\s*['"]?[a-z0-9_-]{8,}|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|\b(?:\d[ -]?){13,19}\b/i.test(
        text,
    );
}

const contextMarker = "\n\n## Project context\n";
const skillMarker = "\n\n## Skill\n";

export function combineInput(prompt: string, context: string, skill: string) {
    return (
        prompt +
        (context.trim() ? contextMarker + context.trim() : "") +
        (skill.trim() ? skillMarker + skill.trim() : "")
    );
}

/**
 * All output comes from the redacted string. When duplicate headings make the
 * split ambiguous, keep it together so no part of the original is reattached.
 */
export function splitRedacted(text: string, hasContext: boolean, hasSkill: boolean) {
    const together = { prompt: text, context: "", skill: "" };
    const chunks = hasSkill ? text.split(skillMarker) : [text];
    if (hasSkill && chunks.length !== 2) return together;
    const parts = hasContext ? chunks[0].split(contextMarker) : [chunks[0]];
    if (hasContext && parts.length !== 2) return together;
    const [prompt, context = ""] = parts;
    const skill = chunks[1] ?? "";
    return combineInput(prompt, context, skill) === text ? { prompt, context, skill } : together;
}
