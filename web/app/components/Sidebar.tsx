"use client";

import { useMessages, useLanguage } from "@/lib/i18n/Language";
import { isLanguage, languages } from "@/lib/i18n/locale";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
    ArrowUpRight,
    BookOpen,
    Blocks,
    Braces,
    ChartNoAxesColumn,
    ChevronDown,
    FileSearch,
    FolderArchive,
    FileSliders,
    FolderClosed,
    GitCompareArrows,
    GitPullRequest,
    Github,
    Globe,
    Menu,
    Moon,
    NotebookText,
    PanelLeft,
    Plug,
    PlayCircle,
    ScanLine,
    Search,
    Settings2,
    ShieldCheck,
    Sun,
    Terminal,
    Workflow,
    X,
    type LucideIcon,
} from "lucide-react";

type Item = [string, string, LucideIcon, string[]?];
const promptTools: Item[] = [
    ["Compiler", "/", Braces],
    ["Agent Lab", "/lab", GitCompareArrows],
    ["Token Optimizer", "/optimizer", ScanLine],
    ["Benchmark", "/benchmark", ChartNoAxesColumn],
];
const generatorTools: Item[] = [
    ["Agent Generator", "/agentic-coding/agents", Workflow, ["/agent-generator"]],
    ["Skill Generator", "/agentic-coding/skills", FileSliders, ["/skills-generator"]],
    ["Agent Packs", "/agent-packs", FolderArchive],
    ["Projects", "/agentic-coding", FolderClosed, ["/agentic-coding/projects/export"]],
];
const repoTools: Item[] = [
    ["Project memory", "/workspace", NotebookText],
    ["Review center", "/review", GitPullRequest],
    ["PR Safety", "/pr-safety", ShieldCheck],
    ["Review instructions", "/agentic-coding/instructions", FileSearch],
];
const settings: Item = ["AI connections", "/connections", Settings2];
const tour: Item = ["Product tour", "/tour", PlayCircle];
const pages = [...promptTools, ...generatorTools, ...repoTools, settings, tour];
const repo = "https://github.com/madara88645/Compiler";
const resources: Item[] = [
    ["GitHub repo", repo, Github],
    ["CLI install", repo + "/blob/main/docs/cli.md", Terminal],
    ["VS Code extension", repo + "/blob/main/integrations/vscode-extension/README.md#install", Blocks],
    ["MCP setup", repo + "/blob/main/integrations/mcp-server/README.md", Plug],
];

function Brand({ onClick }: { onClick?: () => void }) {
    const msg = useMessages();
    return (
        <Link href="/" className="pc-brand" aria-label={msg("Prompt Compiler home")} onClick={onClick}>
            <span
                aria-hidden="true"
                className="pc-monogram h-10 w-10 bg-gradient-to-br from-blue-600 to-indigo-600 rounded-xl flex items-center justify-center font-bold text-white shadow-lg shadow-blue-500/20 shrink-0"
            >
                P
            </span>
            Prompt Compiler
        </Link>
    );
}
function LanguagePicker() {
    const { language, chooseLanguage, msg } = useLanguage();
    return (
        <label className="pc-nav-item pc-language">
            <Globe size={16} aria-hidden />
            <select
                aria-label={msg("Interface language")}
                value={language}
                onChange={(e) => {
                    if (isLanguage(e.target.value)) chooseLanguage(e.target.value);
                }}
            >
                {Object.entries(languages).map(([code, label]) => (
                    <option key={code} lang={code} value={code}>
                        {label}
                    </option>
                ))}
            </select>
            <ChevronDown size={14} aria-hidden />
        </label>
    );
}

function ThemeToggle() {
    const msg = useMessages();
    function toggle() {
        const root = document.documentElement;
        const next = root.dataset.theme === "dark" ? "light" : "dark";
        const apply = () => {
            root.dataset.theme = next;
            try {
                localStorage.setItem("compiler.theme", next);
            } catch {
                /* Session-only if storage is blocked. */
            }
        };
        // motion.css turns off per-element color transitions while this flag is set, so the
        // page never shows a half-switched frame. Browsers with view transitions cross-fade
        // the whole page instead; the rest switch in one step.
        root.dataset.themeSwitching = "";
        const done = () => delete root.dataset.themeSwitching;
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        if ("startViewTransition" in document && !reduce) {
            document.startViewTransition(apply).finished.finally(done);
            // Throttled or background tabs can hold a transition open; never leave the flag set.
            setTimeout(done, 1000);
        } else {
            apply();
            requestAnimationFrame(() => requestAnimationFrame(done));
        }
    }
    return (
        <button type="button" className="pc-nav-item" onClick={toggle}>
            <span className="pc-when-light" title={msg("Dark theme")}>
                <Moon size={16} />
                <span className="sr-only">{msg("Dark theme")}</span>
            </span>
            <span className="pc-when-dark" title={msg("Light theme")}>
                <Sun size={16} />
                <span className="sr-only">{msg("Light theme")}</span>
            </span>
        </button>
    );
}

export default function Sidebar() {
    const { language, msg } = useLanguage();
    const path = usePathname() ?? "/";
    const active =
        path.startsWith("/agentic-coding") ||
        generatorTools.some((item) => item[1] === path || item[3]?.includes(path));
    const [shortcutLabel, setShortcutLabel] = useState("Ctrl K");
    const [expanded, setExpanded] = useState(true);
    const [showMobile, setShowMobile] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const [query, setQuery] = useState("");
    const menu = useRef<HTMLDialogElement>(null);
    const search = useRef<HTMLDialogElement>(null);
    const input = useRef<HTMLInputElement>(null);
    const matches = pages.filter(([name, href]) =>
        [name, href, msg(name)].some((term) =>
            term.toLocaleLowerCase(language).includes(query.toLocaleLowerCase(language).trim()),
        ),
    );

    function close() {
        if (menu.current?.open) menu.current.close();
        if (search.current?.open) search.current.close();
    }
    function find() {
        setSearchOpen(true);
        setQuery("");
        if (menu.current?.open) menu.current.close();
        search.current?.showModal();
        input.current?.focus();
    }
    useEffect(() => {
        if (active) queueMicrotask(() => setExpanded(true));
        close();
    }, [path, active]);
    useEffect(() => {
        if (/mac|iphone|ipad/i.test(navigator.platform)) queueMicrotask(() => setShortcutLabel("⌘ K"));
        function shortcut(event: KeyboardEvent) {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                if (search.current?.open) search.current.close();
                else find();
            }
        }
        window.addEventListener("keydown", shortcut);
        return () => window.removeEventListener("keydown", shortcut);
    }, []);

    function item([name, href, Icon, aliases]: Item) {
        return (
            <Link
                key={href}
                href={href}
                aria-label={msg(name)}
                aria-current={path === href || aliases?.includes(path) ? "page" : undefined}
                className="pc-nav-item"
                onClick={close}
            >
                <Icon aria-hidden size={16} strokeWidth={1.7} />
                <span>{msg(name)}</span>
            </Link>
        );
    }
    const group = (name: string, items: Item[]) => (
        <div role="group" aria-label={msg(name)}>
            <div className="pc-nav-label">{msg(name)}</div>
            {items.map(item)}
        </div>
    );
    const nav = (mobile: boolean) => (
        <nav aria-label={msg("Main")} className="pc-nav">
            <div className="pc-nav-scroll">
                <div>
                    <div className="pc-brand-row">
                        <Brand onClick={mobile ? close : undefined} />
                        {mobile && (
                            <button aria-label={msg("Close navigation")} onClick={close}>
                                <X size={18} />
                            </button>
                        )}
                    </div>
                    <button
                        className="pc-nav-item pc-search-trigger"
                        type="button"
                        onClick={find}
                        aria-keyshortcuts="Control+k Meta+k"
                    >
                        <Search size={15} />
                        {msg("Find a tool")}
                        <kbd aria-hidden>{shortcutLabel}</kbd>
                    </button>
                </div>
                {group("Prompt tools", promptTools)}
                <div className="pc-nav-fold">
                    <button
                        type="button"
                        className="pc-nav-label"
                        aria-expanded={expanded}
                        aria-controls={mobile ? "mobile-agentic-coding" : "agentic-coding-navigation"}
                        onClick={() => setExpanded(!expanded)}
                    >
                        {msg("Agentic Coding")}
                        <ChevronDown size={13} aria-hidden />
                    </button>
                    {expanded && (
                        <div id={mobile ? "mobile-agentic-coding" : "agentic-coding-navigation"}>
                            {generatorTools.map(item)}
                        </div>
                    )}
                </div>
                {group("Repo checks", repoTools)}
                <div className="pc-nav-footer">
                    {item(tour)}
                    {item(settings)}
                    <details>
                        <summary className="pc-nav-item">
                            <BookOpen size={16} />
                            {msg("Resources")}
                            <ChevronDown size={14} />
                        </summary>
                        {resources.map(([label, url, Icon]) => (
                            <a
                                key={label}
                                className="pc-nav-item"
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={msg(label)}
                            >
                                <Icon size={15} />
                                {msg(label)}
                                <ArrowUpRight size={13} />
                            </a>
                        ))}
                    </details>
                </div>
            </div>
            <div className="pc-preferences">
                <LanguagePicker />
                <ThemeToggle />
            </div>
        </nav>
    );
    return (
        <>
            <aside className="pc-desktop">{nav(false)}</aside>
            <div className="pc-mobile">
                <Brand />
                <button
                    aria-label={msg("Open navigation")}
                    onClick={() => {
                        setShowMobile(true);
                        menu.current?.showModal();
                    }}
                >
                    <Menu size={21} />
                </button>
                <dialog
                    ref={menu}
                    aria-label={msg("Navigation")}
                    className="pc-drawer"
                    onClose={() => setShowMobile(false)}
                    onClick={(e) => {
                        if (e.target === menu.current) close();
                    }}
                >
                    {showMobile && nav(true)}
                </dialog>
            </div>
            <dialog
                ref={search}
                className="pc-find"
                aria-label={msg("Find a tool")}
                onClose={() => setSearchOpen(false)}
                onClick={(e) => {
                    if (e.target === search.current) close();
                }}
                onKeyDown={(e) => {
                    const links = Array.from(search.current?.querySelectorAll("a") ?? []);
                    const index = links.findIndex((el) => el === e.target);
                    if (e.key === "Enter" && e.target === input.current) links[0]?.click();
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                        e.preventDefault();
                        const next =
                            e.key === "ArrowDown" ? index + 1 : index === -1 ? links.length - 1 : index - 1;
                        (links[next] ?? input.current)?.focus();
                    }
                }}
            >
                <div className="pc-find-field">
                    <PanelLeft size={18} />
                    <input
                        aria-label={msg("Search tools")}
                        placeholder={msg("Find a tool…")}
                        ref={input}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                    <button aria-label={msg("Close search")} onClick={close}>
                        <X size={17} />
                    </button>
                </div>
                {searchOpen && (
                    <div className="pc-find-items">
                        {matches.length ? matches.map(item) : <p>{msg("No tools found.")}</p>}
                    </div>
                )}
            </dialog>
        </>
    );
}
