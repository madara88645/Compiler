import { lines } from "./experiment";

/** Reviewable starting points, never score them without human evidence. */
export function starterChecks(prompt: string) {
    const task = prompt.trim();
    if (!task) return "";
    const paths = [
        ...new Set(
            task.match(/(?:[\w.-]+\/)*[\w-]+\.(?:md|py|tsx?|jsx?|go|json|rs|swift|css|html)\b/gi) ?? [],
        ),
    ].slice(0, 3);
    const tr = /[ıçğıöşü]|(?:görev|dokunma|düzelt|sadece|ekle)\b/i.test(task);
    const tests = /\b(test|tests|pytest|vitest|regression)\b|doğrula|kontrol et/i.test(task);
    const visual = /\b(ui|layout|mobile|responsive|frontend|css)\b|görsel|arayüz|mobil/i.test(task);
    const result = tr
        ? ["İstenen davranış somut bir örnek veya çıktı ile doğrulandı."]
        : ["The requested behavior is demonstrated by an example or observed result."];
    if (paths.length)
        result.push(
            (tr
                ? "Şu dosyalar görev kapsamıyla karşılaştırıldı: "
                : "Check the requested scope against these files: ") + paths.join(", ").slice(0, 165),
        );
    if (tests)
        result.push(
            tr
                ? "Test komutu ve gözlenen sonuç kayıtlı."
                : "The relevant test command and observed result are recorded.",
        );
    if (visual)
        result.push(
            tr ? "Mobil ve masaüstü görünümü kontrol edildi." : "Desktop and mobile layouts were verified.",
        );
    if (result.length === 1)
        result.push(
            tr
                ? "Belirtilen kısıtlar tek tek doğrulandı."
                : "Each stated constraint has supporting evidence.",
        );
    return result.map((s) => "? " + s).join("\n");
}

export function manualDraft(text: string) {
    const items = lines(text)
        .map((line) => line.replace(/^(?:(?:[-*?]|\d+[.)])\s*)+/, "").trim())
        .filter(Boolean);
    if (!items.length || items.length > 12 || items.some((item) => item.length > 250)) return "";
    return [...new Set(items)].map((item) => "? " + item).join("\n");
}
export const draftQuestions = {
    checks: "Draft up to five concrete, testable acceptance checks for this task. One plain sentence per line, no headings or bullets. Use the language of the task. Avoid assuming an implementation, a result, or unprovided requirements.",
    skill: "Write a short reusable skill for this type of task in the language of the task. Give a specific trigger, steps, and how to verify the result. Use plain Markdown body only, without front matter, code fences, or a preamble. Do not include the expected answer.",
    prompt: "Rewrite just the task request in its original language. Preserve explicit constraints, mark unresolved details, and make success observable. Return only the revised prompt. Do not copy the reference context or skill.",
    context:
        "Shorten the project context for this task in its original language. Keep relevant file names, commands, constraints and facts. Do not invent project details. Return only the proposed context.",
};
