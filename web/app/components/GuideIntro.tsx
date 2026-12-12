import type { ReactNode } from "react";
import { FileSliders, FileText, Layers3, ListChecks, Workflow } from "lucide-react";

type GuideKind = "compiler" | "agent" | "skill" | "optimizer";

function Sheet({ compact = false }: { compact?: boolean }) {
    return (
        <g className="pc-sheet">
            <rect width="52" height="64" rx="7" y="3" fill="var(--pc-selected)" />
            <rect width="52" height="64" rx="7" fill="var(--pc-panel)" stroke="var(--pc-border)" />
            <rect x="9" y="11" width="22" height="4" rx="2" fill="var(--pc-series-a)" />
            {(compact ? [33, 24, 30] : [33, 29, 34, 21, 28]).map((w, i) => (
                <rect key={i} x={9} y={23 + i * 7} width={w} height={3} rx={1.5} fill="var(--pc-border)" />
            ))}
        </g>
    );
}

// The compiler's active input lights its route to the same output document.
// This is an illustration, never a processing status or a measured result.
function Drawing({ kind, active }: { kind: GuideKind; active: number }) {
    const Icon = kind === "skill" ? ListChecks : Workflow;
    return (
        <svg viewBox="0 0 176 104" className="pc-drawing" aria-hidden="true" focusable="false">
            {kind === "compiler" ? (
                [FileText, Layers3, FileSliders].map((Input, i) => (
                    <g key={i} className="pc-inlet" data-active={i === active}>
                        <path
                            d={`M46 ${20 + 32 * i} C90 ${20 + 32 * i} 67 ${36 + 16 * i} 114 ${36 + 16 * i}`}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            pathLength={1}
                        />
                        <rect x="22" y={8 + 32 * i} width="24" height="24" rx="6" stroke="currentColor" />
                        <Input x={27} y={13 + 32 * i} size={14} />
                    </g>
                ))
            ) : (
                <>
                    <g transform="translate(10 20)">
                        <Sheet />
                    </g>
                    <path
                        className="pc-link-line"
                        d="M62 52h52m-5-5 5 5-5 5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        pathLength={1}
                    />
                </>
            )}
            <g transform="translate(114 20)">
                <Sheet compact={kind === "optimizer"} />
                {(kind === "skill" || kind === "agent") && (
                    <g transform="translate(24 40)">
                        <rect
                            width={30}
                            height={30}
                            rx={8}
                            fill="var(--pc-selected)"
                            stroke="var(--pc-focus)"
                        />
                        <Icon x={6} y={6} size={18} />
                    </g>
                )}
            </g>
        </svg>
    );
}

export default function GuideIntro({
    kind,
    active = 0,
    title,
    children,
}: {
    kind: GuideKind;
    active?: number;
    title: string;
    children: ReactNode;
}) {
    return (
        <div className="pc-guide">
            {/* Keyed by title so the copy eases in when the Prompt / Context / Skill tab changes. */}
            <div key={title} className="pc-guide-copy">
                <h3>{title}</h3>
                <p>{children}</p>
            </div>
            <Drawing kind={kind} active={active} />
        </div>
    );
}
