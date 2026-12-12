import { useMessages } from "@/lib/i18n/Language";
import { useState, type KeyboardEvent } from "react";
import { ChartNoAxesColumn, FolderArchive, Layers3 } from "lucide-react";
import type { CompileResponse } from "@/lib/api/types";
import { getCompileTabContent } from "@/lib/compileTabContent";
import CopyButton from "./CopyButton";
import DownloadButton from "./DownloadButton";
import IntentPolicyPanel from "./IntentPolicyPanel";
import PolicyBadge from "./PolicyBadge";
import QualityCoach from "./QualityCoach";
import ReadinessBanner from "./ReadinessBanner";
import ResultValueStrip from "./ResultValueStrip";

const views = [
    { id: "user", label: "User Prompt", short: "User", help: "Copy this prompt into your chat or agent." },
    {
        id: "system",
        label: "System Prompt",
        short: "System",
        help: "Instructions for the model’s system message.",
    },
    {
        id: "plan",
        label: "Execution Plan",
        short: "Plan",
        help: "Review the proposed steps before you run them.",
    },
    {
        id: "expanded",
        label: "Long-form",
        short: "Long-form",
        help: "The full request with context included.",
    },
    { id: "intent", label: "Intent", short: "Intent", help: "Review the detected intent and permissions." },
    { id: "json", label: "JSON", short: "JSON", help: "The entire compiler response for other tools." },
    {
        id: "quality",
        label: "Quality Scores",
        short: "Quality",
        help: "Check the clarity and completeness of your input.",
    },
] as const;

type View = (typeof views)[number]["id"];
type Props = {
    result: CompileResponse;
    prompt: string;
    allowModel: boolean;
    model?: string;
    benchmark: () => void;
    buildPack: () => void;
    optimize: (content: string) => void;
};

function ResultInfo({ result }: Pick<Props, "result">) {
    const msg = useMessages();
    const { critique } = result;
    const sources = result.ir_v2?.metadata?.context_snippets ?? result.ir?.metadata?.context_snippets ?? [];
    return (
        <>
            {result.readiness && <ReadinessBanner report={result.readiness} />}
            <div className="st-flex pc-result-info">
                <ResultValueStrip result={result} />
                <PolicyBadge result={result} />
                {sources.length > 0 && (
                    <span className="st-muted st-flex" title={sources.map((s) => s.path).join(", ")}>
                        <Layers3 size={14} />
                        {sources.length} {sources.length === 1 ? msg("source") : msg("sources")}{" "}
                        {msg("retrieved")}
                    </span>
                )}
            </div>
            {critique && (
                <details className="st-details pc-critique">
                    <summary>
                        {msg("Quality check ·")} {critique.score}/100 · {critique.verdict}
                    </summary>
                    <p>{critique.feedback}</p>
                    {critique.issues.map((issue, i) => (
                        <p key={i}>
                            <strong>{issue.type}</strong> {issue.description}
                        </p>
                    ))}
                </details>
            )}
        </>
    );
}

function Content({
    id,
    result,
    prompt,
    allowModel,
    model,
    optimize,
}: Pick<Props, "result" | "prompt" | "allowModel" | "model" | "optimize"> & { id: View }) {
    const msg = useMessages();
    if (id === "quality")
        return (
            <QualityCoach
                key={JSON.stringify([allowModel, model, prompt])}
                model={model}
                prompt={prompt}
                allowModel={allowModel}
            />
        );
    if (id === "intent") return <IntentPolicyPanel result={result} />;

    const text = id === "json" ? JSON.stringify(result, null, 2) : getCompileTabContent(result, id);
    return (
        <>
            {id === "json" ? (
                <pre tabIndex={0}>{text}</pre>
            ) : (
                <textarea
                    id="compiled-output"
                    aria-label={msg("Compiled prompt output")}
                    readOnly
                    value={text}
                />
            )}
            <div className="st-flex pc-output-actions">
                {id !== "json" && (
                    <button
                        type="button"
                        className="st-btn small"
                        onClick={() => optimize(text)}
                        disabled={!text}
                    >
                        {msg("Send to Optimizer")}
                    </button>
                )}
                <DownloadButton
                    className="st-btn"
                    content={text}
                    filename={id === "json" ? "compile-result.json" : `${id}-prompt.md`}
                    mimeType={id === "json" ? "application/json" : "text/markdown"}
                    label={id === "json" ? msg("Download as JSON") : msg("Download as Markdown")}
                />
                <CopyButton className="st-btn primary" text={text} />
            </div>
        </>
    );
}

export default function CompilerOutput({
    result,
    prompt,
    allowModel,
    model,
    benchmark,
    buildPack,
    optimize,
}: Props) {
    const msg = useMessages();
    const [active, setActive] = useState<View>("user");
    function move(event: KeyboardEvent<HTMLButtonElement>, i: number) {
        const keys: Record<string, number> = {
            ArrowLeft: (i + views.length - 1) % views.length,
            ArrowRight: (i + 1) % views.length,
            Home: 0,
            End: views.length - 1,
        };
        const next = views[keys[event.key]];
        if (!next) return;
        event.preventDefault();
        setActive(next.id);
        document.getElementById("tab-" + next.id)?.focus();
    }
    return (
        <div className="pc-compiled">
            <ResultInfo result={result} />
            <div className="pc-output-tabs" role="tablist" aria-label={msg("Output views")}>
                {views.map(({ id, label, short, help }, i) => (
                    <button
                        key={id}
                        id={"tab-" + id}
                        role="tab"
                        type="button"
                        aria-selected={active === id}
                        aria-label={msg(label)}
                        aria-controls={"tabpanel-" + id}
                        title={msg(help)}
                        tabIndex={active === id ? 0 : -1}
                        onClick={() => setActive(id)}
                        onKeyDown={(event) => move(event, i)}
                    >
                        <span>{msg(label)}</span>
                        <span>{msg(short)}</span>
                    </button>
                ))}
            </div>
            {views.map(({ id, help }) => (
                <div
                    role="tabpanel"
                    key={id}
                    id={"tabpanel-" + id}
                    aria-labelledby={"tab-" + id}
                    className="pc-view"
                    hidden={active !== id}
                >
                    {active === id && (
                        <>
                            <p className="st-muted">{msg(help)}</p>
                            <Content
                                id={id}
                                result={result}
                                prompt={prompt}
                                allowModel={allowModel}
                                model={model}
                                optimize={optimize}
                            />
                        </>
                    )}
                </div>
            ))}
            <div className="st-flex pc-next">
                <button
                    className="st-btn quiet"
                    type="button"
                    onClick={benchmark}
                    aria-label={msg("Benchmark this prompt — raw vs compiled")}
                    title={msg("Compare raw and compiled prompts")}
                >
                    <ChartNoAxesColumn /> {msg("Benchmark")}
                </button>
                <button
                    type="button"
                    className="st-btn quiet"
                    onClick={buildPack}
                    aria-label={msg("Build agent pack from this compiled prompt")}
                    title={msg("Use the compiled user prompt in Agent Packs")}
                >
                    <FolderArchive /> {msg("Build agent pack")}
                </button>
            </div>
        </div>
    );
}
