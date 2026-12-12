"use client";

import { useMessages } from "@/lib/i18n/Language";
import { useDeferredValue, useMemo, useEffect, useState, useSyncExternalStore } from "react";
import { diff_match_patch, DIFF_INSERT, DIFF_DELETE, DIFF_EQUAL } from "diff-match-patch";

interface DiffViewerProps {
    oldText: string;
    newText: string;
}

type DomPurifyModule = typeof import("dompurify");

let domPurifyPromise: Promise<DomPurifyModule["default"]> | null = null;

function getDomPurify() {
    if (!domPurifyPromise) {
        domPurifyPromise = import("dompurify").then((module) => module.default);
    }
    return domPurifyPromise;
}

/**
 * Custom HTML builder for diffs — avoids diff_prettyHtml's inline styles
 * which clash with our dark theme (light bg + light text = unreadable).
 */
function buildDarkThemeHtml(diffs: [number, string][]): string {
    const parts: string[] = [];
    for (const [op, text] of diffs) {
        const escaped = text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\n/g, "<br>");

        switch (op) {
            case DIFF_INSERT:
                parts.push(`<span class="diff-added">${escaped}</span>`);
                break;
            case DIFF_DELETE:
                parts.push(`<span class="diff-removed">${escaped}</span>`);
                break;
            case DIFF_EQUAL:
            default:
                parts.push(`<span class="diff-equal">${escaped}</span>`);
                break;
        }
    }
    return parts.join("");
}

export default function DiffViewer({ oldText, newText }: DiffViewerProps) {
    const msg = useMessages();
    const isClient = useSyncExternalStore(
        () => () => undefined,
        () => true,
        () => false,
    );
    const [sanitizedHtml, setSanitizedHtml] = useState<string | null>(null);

    const deferredOldText = useDeferredValue(oldText);
    const deferredNewText = useDeferredValue(newText);

    const rawHtmlContent = useMemo(() => {
        try {
            const dmp = new diff_match_patch();
            const diffs = dmp.diff_main(deferredOldText, deferredNewText);
            dmp.diff_cleanupSemantic(diffs);
            return buildDarkThemeHtml(diffs);
        } catch {
            return "<div>Error loading diff tool</div>";
        }
    }, [deferredOldText, deferredNewText]);

    useEffect(() => {
        let cancelled = false;

        if (!isClient) {
            return undefined;
        }

        async function sanitizeHtml() {
            try {
                const DOMPurify = await getDomPurify();
                if (!cancelled) {
                    setSanitizedHtml(DOMPurify.sanitize(rawHtmlContent));
                }
            } catch (error) {
                console.error("Failed to load DOMPurify:", error);
                if (!cancelled) {
                    // Fallback: Fail securely rather than exposing XSS
                    setSanitizedHtml("<div>Error: Diff viewer failed to initialize securely.</div>");
                }
            }
        }

        void sanitizeHtml();

        return () => {
            cancelled = true;
        };
    }, [isClient, rawHtmlContent]);

    // Avoid hydration mismatch by not rendering the dangerouslySetInnerHTML until client mounts
    if (!isClient || sanitizedHtml === null) {
        return (
            <div className="w-full h-full bg-black/20 rounded-xl border border-white/5 overflow-hidden flex flex-col">
                <div className="px-4 py-2 border-b border-white/5 bg-white/5 flex items-center justify-between shrink-0">
                    <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                        {msg("Semantic Diff")}
                    </span>
                    <div className="flex gap-3 text-[10px] font-mono">
                        <span className="flex items-center gap-1.5">
                            <div className="w-2 h-2 bg-emerald-500/30 border border-emerald-500/60 rounded-sm"></div>{" "}
                            {msg("Added")}
                        </span>
                        <span className="flex items-center gap-1.5">
                            <div className="w-2 h-2 bg-red-500/30 border border-red-500/60 rounded-sm"></div>{" "}
                            {msg("Removed")}
                        </span>
                    </div>
                </div>
                <div className="p-4 font-mono text-xs md:text-sm text-zinc-300 flex-1">
                    {msg("Loading diff...")}
                </div>
            </div>
        );
    }

    return (
        <div className="w-full h-full bg-black/20 rounded-xl border border-white/5 overflow-hidden flex flex-col">
            <div className="px-4 py-2 border-b border-white/5 bg-white/5 flex items-center justify-between shrink-0">
                <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                    {msg("Semantic Diff")}
                </span>
                <div className="flex gap-3 text-[10px] font-mono">
                    <span className="flex items-center gap-1.5">
                        <div className="w-2 h-2 bg-emerald-500/30 border border-emerald-500/60 rounded-sm"></div>{" "}
                        {msg("Added")}
                    </span>
                    <span className="flex items-center gap-1.5">
                        <div className="w-2 h-2 bg-red-500/30 border border-red-500/60 rounded-sm"></div>{" "}
                        {msg("Removed")}
                    </span>
                </div>
            </div>
            <div
                className="p-4 font-mono text-xs md:text-sm text-zinc-300 overflow-auto whitespace-pre-wrap leading-relaxed diff-content flex-1"
                dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
            />
        </div>
    );
}
