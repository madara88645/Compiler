export const languages = { en: "English", tr: "Türkçe" } as const;
export type Language = keyof typeof languages;
export const defaultLanguage: Language = "en";
const preference = "compiler.language";

export function isLanguage(value: unknown): value is Language {
    return value === "en" || value === "tr";
}

// A link can select a language without overwriting the visitor's saved preference.
// Browser locale, project name and the contents of the editor are never signals.
export function initialLanguage(): Language {
    if (typeof window === "undefined") return defaultLanguage;
    const linked = new URLSearchParams(window.location.search).get("lang");
    if (isLanguage(linked)) return linked;
    try {
        const saved = localStorage.getItem(preference);
        if (isLanguage(saved)) return saved;
    } catch {
        // Storage can be disabled in private browsing.
    }
    return defaultLanguage;
}

export function saveLanguage(language: Language) {
    const url = new URL(window.location.href);
    try {
        localStorage.setItem(preference, language);
    } catch {
        // Keep the choice on reload even when storage is unavailable.
        url.searchParams.set("lang", language);
    }
    if (url.searchParams.has("lang")) {
        url.searchParams.set("lang", language);
        try {
            window.history.replaceState(window.history.state, "", url);
        } catch {
            // Restricted frames can disallow history changes. The UI can still switch.
        }
    }
}
