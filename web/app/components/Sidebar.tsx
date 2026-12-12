"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
    ArrowUpRight,
    Blocks,
    Bot,
    ChevronDown,
    Code2,
    FlaskConical,
    FolderKanban,
    GitPullRequest,
    Github,
    Layers3,
    Menu,
    NotebookText,
    Plug,
    ShieldCheck,
    Sparkles,
    Swords,
    Terminal,
    WandSparkles,
    X,
    Zap,
    type LucideIcon,
} from "lucide-react";

type Item = [string, string, LucideIcon, string[]?];
const promptTools: Item[] = [
    ["Compiler", "/", Code2],
    ["Agent Lab", "/lab", FlaskConical],
    ["Token Optimizer", "/optimizer", WandSparkles],
    ["Benchmark", "/benchmark", Swords],
];
const repoTools: Item[] = [
    ["Project memory", "/workspace", NotebookText],
    ["Review center", "/review", GitPullRequest],
    ["PR Safety", "/pr-safety", ShieldCheck],
];
const generatorTools: Item[] = [
    [
        "Projects",
        "/agentic-coding",
        FolderKanban,
        ["/agent-packs", "/agentic-coding/projects/export", "/agentic-coding/instructions"],
    ],
    ["Agent Generator", "/agentic-coding/agents", Bot, ["/agent-generator"]],
    ["Skill Generator", "/agentic-coding/skills", Zap, ["/skills-generator"]],
];
const repo = "https://github.com/madara88645/Compiler";
const resources: Item[] = [
    ["GitHub repo", repo, Github],
    ["CLI install", repo + "/blob/main/docs/cli.md", Terminal],
    ["VS Code extension", repo + "/blob/main/integrations/vscode-extension/README.md#install", Blocks],
    ["MCP setup", repo + "/blob/main/integrations/mcp-server/README.md", Plug],
];

function Brand() {
    return (
        <Link href="/" className="pc-brand" aria-label="Prompt Compiler home">
            <svg width="30" height="31" viewBox="0 0 32 32" fill="none" aria-hidden="true">
                <path d="M2 9 16 1l14 8-6 3.5L16 8l-8 4.5Z" fill="#85F0C5" />
                <path d="M2 13l14 8 14-8v7l-14 8-14-8Z" fill="#54D6AC" />
                <path d="m16 21 14-8v7l-14 8Z" fill="#2F9C82" />
                <path d="m9.5 15.5 6.5-4 6.5 4-6.5 3.7Z" fill="#D0FDE7" />
            </svg>
            Compiler
        </Link>
    );
}

export default function Sidebar() {
    const path = usePathname() ?? "/";
    const active =
        path.startsWith("/agentic-coding") || generatorTools.some((item) => item[3]?.includes(path));
    const [expanded, setExpanded] = useState(active);
    const menu = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        if (active) queueMicrotask(() => setExpanded(true));
        menu.current?.close();
    }, [path, active]);
    const group = (name: string, items: Item[]) => (
        <div role="group" aria-label={name}>
            <div className="pc-nav-label">{name}</div>
            {items.map(item)}
        </div>
    );
    function item([name, href, Icon, aliases]: Item) {
        return (
            <Link
                key={href}
                href={href}
                aria-label={name}
                aria-current={path === href || aliases?.includes(path) ? "page" : undefined}
                className="pc-nav-item"
                onClick={() => menu.current?.close()}
            >
                <Icon aria-hidden size={17} strokeWidth={1.7} />
                <span>{name}</span>
                {href === "/lab" && (
                    <span className="pc-new" aria-hidden>
                        NEW
                    </span>
                )}
            </Link>
        );
    }
    const nav = (mobile: boolean) => (
        <nav aria-label="Main" className="pc-nav">
            <div className="pc-brand-row">
                <Brand />
                {mobile && (
                    <button aria-label="Close navigation" onClick={() => menu.current?.close()}>
                        <X size={18} />
                    </button>
                )}
            </div>
            {group("Prompt tools", promptTools)}
            {group("Repo checks", repoTools)}
            <div className="pc-nav-fold">
                <button
                    type="button"
                    className="pc-nav-item"
                    aria-expanded={expanded}
                    aria-controls={mobile ? "mobile-agentic-coding" : "agentic-coding-navigation"}
                    onClick={() => setExpanded(!expanded)}
                >
                    <Layers3 size={17} aria-hidden />
                    <span>Agentic Coding</span>
                    <ChevronDown size={14} aria-hidden />
                </button>
                {expanded && (
                    <div
                        className="pc-nav-sub"
                        id={mobile ? "mobile-agentic-coding" : "agentic-coding-navigation"}
                    >
                        {generatorTools.map(item)}
                    </div>
                )}
            </div>
            <div className="pc-nav-footer">
                <Link href="/lab" className="pc-nav-help" onClick={() => menu.current?.close()}>
                    <Sparkles size={15} />
                    Compare agents
                    <ArrowUpRight size={14} />
                </Link>
                <div className="pc-resources">
                    {resources.map(([label, url, Icon]) => (
                        <a
                            key={label}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={label}
                            title={label}
                        >
                            <Icon size={17} />
                        </a>
                    ))}
                </div>
            </div>
        </nav>
    );
    const [showMobile, setShowMobile] = useState(false);
    return (
        <>
            <aside className="pc-desktop">{nav(false)}</aside>
            <div className="pc-mobile">
                <Brand />
                <button
                    aria-label="Open navigation"
                    onClick={() => {
                        setShowMobile(true);
                        menu.current?.showModal();
                    }}
                >
                    <Menu size={22} />
                </button>
                <dialog
                    ref={menu}
                    className="pc-drawer"
                    onClose={() => setShowMobile(false)}
                    onClick={(e) => {
                        if (e.target === menu.current) menu.current.close();
                    }}
                >
                    {showMobile && nav(true)}
                </dialog>
            </div>
        </>
    );
}
