import { useMessages } from "@/lib/i18n/Language";
import { useRef } from "react";
import { toast } from "sonner";
import { formatSearchResultForPrompt, formatSearchScore } from "../../../lib/api/promptc";
import type { RagSearchResult } from "../../../lib/api/types";

type RagSearchPanelProps = {
    query: string;
    setQuery: (q: string) => void;
    searching: boolean;
    results: RagSearchResult[];
    onRunSearch: () => void;
    onInsertContext: (text: string) => void;
};

export default function RagSearchPanel({
    query,
    setQuery,
    searching,
    results,
    onRunSearch,
    onInsertContext,
}: RagSearchPanelProps) {
    const msg = useMessages();
    const inputRef = useRef<HTMLInputElement>(null);

    // Guarantee a single mouse click focuses the input. Some ancestor layout
    // layers can otherwise swallow the initial focus, forcing users to press
    // Tab first (see issue #762).
    const focusInput = () => inputRef.current?.focus();

    return (
        <div className="flex flex-col gap-2">
            <div className="flex gap-2">
                <div className="relative flex-1" onClick={focusInput}>
                    <label htmlFor="search-context" className="sr-only">
                        {msg("Search context...")}
                    </label>
                    <input
                        id="search-context"
                        ref={inputRef}
                        type="text"
                        aria-label={msg("Search context...")}
                        className="w-full rounded-lg border border-white/5 bg-black/30 p-2 pr-8 font-mono text-xs transition-colors placeholder-zinc-600 focus:border-blue-500/30 focus:outline-none"
                        placeholder={msg("Search context...")}
                        value={query}
                        onClick={focusInput}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && onRunSearch()}
                    />
                    {query && (
                        <button
                            type="button"
                            onClick={() => {
                                setQuery("");
                            }}
                            aria-label={msg("Clear search")}
                            title={msg("Clear search")}
                            className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full flex items-center justify-center text-[10px] text-zinc-500 hover:text-zinc-300 hover:bg-white/5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-500"
                        >
                            ×
                        </button>
                    )}
                </div>
                <button
                    type="button"
                    onClick={onRunSearch}
                    disabled={searching || !query.trim()}
                    aria-busy={searching}
                    title={!query.trim() ? msg("Enter a query first to search") : msg("Search")}
                    aria-label={msg("Search")}
                    className="rounded-lg border border-blue-500/20 bg-blue-500/10 px-3 text-xs font-medium text-blue-400 transition-all hover:bg-blue-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {msg("Search")}
                </button>
            </div>

            <div className="custom-scrollbar flex max-h-32 flex-col gap-2 overflow-y-auto pr-1 sm:max-h-40">
                {!searching && query && results.length === 0 && (
                    <div className="flex flex-col items-center gap-2 py-4 bg-white/[0.02] rounded-lg border border-dashed border-white/5">
                        <span className="text-[10px] text-zinc-500 text-center">
                            {msg('No results found for "')}
                            {query}&quot;
                        </span>
                        <button
                            type="button"
                            onClick={() => setQuery("")}
                            className="px-3 py-1 text-[10px] font-medium text-blue-400 bg-blue-500/10 border border-blue-500/20 rounded-md hover:bg-blue-500/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                            aria-label={msg("Clear search query")}
                        >
                            {msg("Clear search")}
                        </button>
                    </div>
                )}

                {results.map((result, index) => (
                    <div
                        key={`${result.path}-${index}`}
                        className="group flex flex-col gap-1.5 p-3 bg-white/5 rounded-xl border border-white/5 hover:border-white/10 transition-all hover:bg-white/[0.07]"
                    >
                        <div className="flex justify-between items-center gap-2">
                            <span className="text-[10px] text-zinc-500 font-mono truncate max-w-[180px] bg-black/20 px-1.5 py-0.5 rounded">
                                {result.path}
                            </span>
                            <span className="text-[10px] text-green-400/80 font-mono bg-green-500/10 px-1.5 py-0.5 rounded">
                                {formatSearchScore(result)}
                            </span>
                        </div>
                        <div className="text-xs text-zinc-300 line-clamp-3 leading-relaxed opacity-80 group-hover:opacity-100">
                            {result.snippet}
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                onInsertContext(formatSearchResultForPrompt(result));
                                toast.success(msg("Snippet inserted into prompt"));
                            }}
                            aria-label={msg("Insert snippet from {path} into prompt", { path: result.path })}
                            className="mt-1 self-start text-[10px] text-blue-300 hover:text-blue-200 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-500 rounded transition-all flex items-center gap-1 font-medium"
                        >
                            <span>+</span> {msg("Insert into Prompt")}
                        </button>
                    </div>
                ))}
            </div>
        </div>
    );
}
