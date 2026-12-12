"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { defaultLanguage, initialLanguage, saveLanguage, type Language } from "./locale";
import { translator, type Translate } from "./messages";

type Choice = { language: Language; msg: Translate };
type Preferences = Choice & { chooseLanguage: (language: Language) => void };
const english: Choice = { language: defaultLanguage, msg: translator() };
const LanguageContext = createContext<Preferences>({ ...english, chooseLanguage: () => {} });

export function LanguageProvider({ children }: { children: ReactNode }) {
    const [choice, setChoice] = useState(english);
    const [failed, setFailed] = useState(false);
    const revision = useRef(0);
    const invalidate = useCallback(() => {
        revision.current++;
    }, []);

    const change = useCallback(async (language: Language, remember: boolean) => {
        const current = ++revision.current;
        let next = english;
        if (language === "tr") {
            try {
                const { default: turkish } = await import("./tr");
                next = { language, msg: translator(turkish) };
            } catch {
                if (current === revision.current) setFailed(true);
                return;
            }
        }
        if (current !== revision.current) return;
        if (remember) saveLanguage(language);
        document.documentElement.lang = language;
        setFailed(false);
        setChoice(next);
    }, []);

    useEffect(() => {
        // Keep static HTML and the first React render in English.
        let mounted = true;
        const restore = () => {
            if (mounted) void change(initialLanguage(), false);
        };
        queueMicrotask(restore);
        window.addEventListener("popstate", restore);
        return () => {
            mounted = false;
            invalidate();
            window.removeEventListener("popstate", restore);
        };
    }, [change, invalidate]);

    return (
        <LanguageContext.Provider value={{ ...choice, chooseLanguage: (lang) => void change(lang, true) }}>
            {failed && (
                <p role="alert">Could not load Turkish. Check your connection and select Türkçe again.</p>
            )}
            {children}
        </LanguageContext.Provider>
    );
}

export const useLanguage = () => useContext(LanguageContext);
export const useMessages = () => useLanguage().msg;

// A one-shot startup toast can mount before the saved catalog finishes loading.
export function Message({ children }: { children: string }) {
    const msg = useMessages();
    return msg(children);
}
