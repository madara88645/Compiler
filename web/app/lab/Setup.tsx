"use client";
import { useMessages } from "@/lib/i18n/Language";
import { hostOf } from "@/lib/lab/agents";

import { useEffect, useRef, useState } from "react";
import {
    Workflow,
    Braces,
    Check,
    ChevronDown,
    FileText,
    Layers,
    Plus,
    Power,
    SlidersHorizontal,
    Trash2,
    Upload,
    PencilLine,
    FileSliders,
} from "lucide-react";
import { toast } from "sonner";
import { compilePrompt } from "@/lib/api/promptc";
import { getCompileTabContent } from "@/lib/compileTabContent";
import { lines, tokens, type Experiment } from "@/lib/lab/experiment";
import { useProjects } from "../hooks/useProjects";
import { modelLabel, PlanUsage, ConnectionsLink, type Model } from "../components/ConnectedModels";

export function LoadText({ onLoad }: { onLoad: (text: string, name: string) => void }) {
    const msg = useMessages();
    return (
        <label className="st-btn quiet file-action">
            <Upload />
            {msg("Load file")}
            <input
                type="file"
                aria-label={msg("Load text file")}
                accept=".txt,.md,.mdc,.json,.ts,.tsx,.py,.js"
                onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    if (
                        file.size > 80_000 ||
                        !/\.(txt|md|mdc|json|ts|tsx|py|js)$/i.test(file.name) ||
                        /^\.env|credentials|secret/i.test(file.name)
                    ) {
                        toast.error(msg("Choose a small text file without credentials."));
                        return;
                    }
                    try {
                        const text = await file.text();
                        if (!text.trim() || text.length > 20_000 || text.includes("\u0000")) throw Error();
                        onLoad(text, file.name);
                    } catch {
                        toast.error(msg("Choose readable text up to 20,000 characters."));
                    }
                }}
            />
        </label>
    );
}

const fields = [
    { name: "Prompt", icon: FileText },
    { name: "Context", icon: Layers },
    { name: "Skills", icon: FileSliders },
];
const agents = ["Codex", "Claude Code", "Cursor", "Gemini CLI", "Copilot"];
type Props = {
    value: Experiment;
    edit: (delta: Partial<Experiment>) => boolean;
    example: boolean;
    live: boolean;
    setLive: (live: boolean) => void;
    enabled: boolean;
    models: Model[];
};

export default function Setup({ value: v, edit, example, live, setLive, enabled, models }: Props) {
    const msg = useMessages();
    const [tab, setTab] = useState(0);
    const [pending, setPending] = useState(false);
    const [skill, setSkill] = useState(0);
    const [custom, setCustom] = useState("");
    // Compilation may finish after a trial was recorded or a batch began.
    // Always ask the current editor to check for unsaved work.
    const latest = useRef<{ value: Experiment; edit: Props["edit"] } | undefined>({ value: v, edit });
    useEffect(() => {
        latest.current = { value: v, edit };
        return () => {
            latest.current = undefined;
        };
    }, [v, edit]);
    const { projects } = useProjects();
    const selected = Math.min(skill, v.skills.length - 1);
    const current = v.skills[selected];
    const updateSkill = (change: Partial<typeof current>) =>
        edit({ skills: v.skills.map((s, i) => (i === selected ? { ...s, ...change } : s)) });
    const counts = [
        v.prompt.trim() ? 1 : 0,
        v.context.trim() ? 1 : 0,
        v.skills.filter((s) => s.text.trim()).length,
    ];
    const text = tab === 0 ? v.prompt : tab === 1 ? v.context : current.text;
    function changeText(next: string, name?: string) {
        if (tab === 0) edit({ prompt: next, compiled: "" });
        else if (tab === 1) edit({ context: next });
        else updateSkill({ text: next, ...(name ? { name: name.slice(0, 64) } : {}) });
    }
    async function compile() {
        setPending(true);
        try {
            const r = await compilePrompt({
                text: v.prompt,
                mode: "conservative",
                v2: false,
                render_v2_prompts: true,
                diagnostics: false,
            });
            if (latest.current?.value !== v) return;
            if (r.ir_v2?.metadata?.security?.is_safe === false || r.ir?.metadata?.security?.is_safe === false)
                throw Error();
            latest.current.edit({ compiled: getCompileTabContent(r, "expanded") });
        } catch {
            toast.error(msg("Unable to compile safely. Review the prompt or paste a revision."));
        } finally {
            setPending(false);
        }
    }
    const modelNames = new Map(models.map((m) => [m.id, modelLabel(m)]));
    const compact = live && models.length > 8;
    const chooseAgent = (a: string) => {
        const next = v.agents.includes(a) ? v.agents.filter((x) => x !== a) : [...v.agents, a];
        return next.length <= 3 && edit({ agents: next });
    };
    function addTarget() {
        const id = custom.trim();
        if (!id || v.agents.length >= 3 || v.agents.some((a) => a.toLowerCase() === id.toLowerCase())) return;
        if (chooseAgent(id)) setCustom("");
    }
    return (
        <section className="st-card lab-setup">
            <div className="st-card-head">
                <h2>
                    <SlidersHorizontal />
                    {msg("Experiment setup")}
                </h2>
            </div>
            <fieldset className="st-stack" disabled={pending}>
                <div>
                    <div className="lab-tabs input-tabs">
                        {fields.map(({ name, icon: Icon }, i) => (
                            <button key={name} aria-pressed={tab === i} onClick={() => setTab(i)}>
                                <Icon />
                                {msg(name)}
                                {i !== 0 && counts[i] > 0 && <span>{counts[i]}</span>}
                            </button>
                        ))}
                    </div>
                    {tab === 1 && projects.length > 0 && (
                        <select
                            className="lab-project"
                            aria-label={msg("Load project context")}
                            value={v.project}
                            onChange={(e) => {
                                const p = projects.find((p) => p.id === e.target.value);
                                edit({
                                    project: p?.id ?? "",
                                    context: p
                                        ? [p.name, p.stack, p.goal, p.rules].filter(Boolean).join("\n")
                                        : v.context,
                                });
                            }}
                        >
                            <option value="">{msg("Choose a project brief")}</option>
                            {projects.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.name}
                                </option>
                            ))}
                        </select>
                    )}
                    {tab === 2 && (
                        <>
                            <div className="st-flex lab-skill-pills">
                                {v.skills.map((s, i) => (
                                    <button
                                        key={i}
                                        className="st-btn small"
                                        aria-pressed={i === selected}
                                        onClick={() => setSkill(i)}
                                    >
                                        {s.name || msg("Untitled")}
                                    </button>
                                ))}
                                {v.skills.length < 3 && (
                                    <button
                                        className="st-btn quiet"
                                        onClick={() => {
                                            edit({
                                                skills: [
                                                    ...v.skills,
                                                    {
                                                        name: msg("Skill {number}", {
                                                            number: v.skills.length + 1,
                                                        }),
                                                        text: "",
                                                    },
                                                ],
                                            });
                                            setSkill(v.skills.length);
                                        }}
                                    >
                                        <Plus />
                                        {msg("Skill")}
                                    </button>
                                )}
                            </div>
                            <div className="st-flex lab-skill-name">
                                <input
                                    aria-label={msg("Skill name")}
                                    maxLength={64}
                                    value={current.name}
                                    placeholder={msg("Name this skill")}
                                    onChange={(e) => updateSkill({ name: e.target.value })}
                                />
                                {v.skills.length > 1 && (
                                    <button
                                        className="st-btn quiet"
                                        aria-label={msg("Remove skill")}
                                        onClick={() => {
                                            edit({ skills: v.skills.filter((_, i) => i !== selected) });
                                            setSkill(0);
                                        }}
                                    >
                                        <Trash2 />
                                    </button>
                                )}
                            </div>
                        </>
                    )}
                    <div className="lab-text">
                        <textarea
                            aria-label={msg(fields[tab].name + " text")}
                            value={text}
                            onChange={(e) => changeText(e.target.value)}
                            rows={5}
                            maxLength={20000}
                            placeholder={msg(
                                [
                                    "Describe the task you want each agent to complete…",
                                    "Paste relevant project facts, code or constraints…",
                                    "Paste SKILL.md or describe a reusable procedure…",
                                ][tab],
                            )}
                        />
                        <div className="st-flex st-between">
                            <LoadText onLoad={changeText} />
                            <span className="st-count">
                                ~{tokens(text)} {msg("tokens")}
                            </span>
                        </div>
                    </div>
                    {tab === 0 && v.agentProfile && (
                        <div className="st-callout">
                            <div className="st-flex st-between">
                                <strong>
                                    {msg("Agent profile ·")} {v.agentProfile.name}
                                </strong>
                                <button
                                    className="st-btn small"
                                    onClick={() => edit({ agentProfile: undefined })}
                                >
                                    {msg("Remove profile")}
                                </button>
                            </div>
                            <p>
                                {msg(
                                    "Run the same request with and without the profile in clean project copies. Record the trace in each trial. Hosted model runs cannot install files.",
                                )}
                            </p>
                        </div>
                    )}
                    {tab === 0 && (
                        <details className="st-details" open={v.compiled ? true : undefined}>
                            <summary>
                                <PencilLine />
                                {v.compiled ? msg("Compiled variant") : msg("Compare a revised prompt")}
                                <ChevronDown />
                            </summary>
                            <div className="st-stack">
                                <p>
                                    {msg(
                                        "Context and skills will use this revision. The original stays as the control.",
                                    )}
                                </p>
                                <textarea
                                    aria-label={msg("Compiled variant")}
                                    rows={4}
                                    maxLength={20000}
                                    placeholder={msg("Paste your revision or compile on this server.")}
                                    value={v.compiled}
                                    onChange={(e) => edit({ compiled: e.target.value })}
                                />
                                <button
                                    className="st-btn"
                                    onClick={compile}
                                    disabled={!v.prompt.trim() || pending}
                                >
                                    {pending ? msg("Compiling…") : msg("Compile without AI")}
                                </button>
                            </div>
                        </details>
                    )}
                    {tab === 0 && v.boundaries && (
                        <details className="st-details">
                            <summary>{msg("Fixed task boundaries")}</summary>
                            <p>{msg("Included in every trial from this project.")}</p>
                            <pre>{v.boundaries}</pre>
                        </details>
                    )}
                    {tab === 1 && (
                        <div className="st-flex st-between">
                            <label className="st-check">
                                <input
                                    type="checkbox"
                                    checked={v.sweep}
                                    onChange={(e) => edit({ sweep: e.target.checked })}
                                />
                                {msg("Also test shorter context")}
                            </label>
                            {v.sweep && (
                                <select
                                    aria-label={msg("Context excerpt")}
                                    value={v.excerpt ?? 50}
                                    onChange={(e) =>
                                        edit({
                                            excerpt:
                                                e.target.value === "all"
                                                    ? "all"
                                                    : (Number(e.target.value) as 25 | 50 | 75),
                                        })
                                    }
                                >
                                    <option value="all">{msg("25%, 50% and 75%")}</option>
                                    {[25, 50, 75].map((n) => (
                                        <option key={n} value={n}>
                                            {msg("First")} {n}%
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>
                    )}
                    {tab === 1 && v.sweep && (
                        <p className="st-muted">
                            {msg(
                                "Test the start of the context up to each cutoff, alone and with any skills. Shorter versions stop at whole words. Duplicate and empty excerpts are skipped. Check the trial count before running.",
                            )}
                        </p>
                    )}
                    {tab === 2 && (
                        <>
                            <p className="st-muted">
                                {msg("Each skill is tested separately, then together. Up to three skills.")}
                            </p>
                            {live && <PlanUsage ids={v.agents} />}
                            {compact && (
                                <select
                                    aria-label={msg("Add live model")}
                                    value=""
                                    disabled={v.agents.length >= 3}
                                    onChange={(event) => chooseAgent(event.target.value)}
                                >
                                    <option value="" disabled>
                                        {msg("Add a model ·")} {v.agents.length}/3 selected
                                    </option>
                                    {models
                                        .filter((m) => !v.agents.includes(m.id))
                                        .map((m) => (
                                            <option key={m.id} value={m.id}>
                                                {modelNames.get(m.id)}
                                            </option>
                                        ))}
                                </select>
                            )}
                            {!live && (
                                <label className="st-check">
                                    <input
                                        type="checkbox"
                                        checked={!!v.nativeSkills}
                                        onChange={(e) => edit({ nativeSkills: e.target.checked })}
                                    />
                                    {msg("Test project SKILL.md files")}
                                </label>
                            )}
                            {v.nativeSkills && (
                                <p className="st-muted">
                                    {msg(
                                        "The prompt omits skill text. Download the trial kit and install each overlay in a clean project. Claude uses .claude/skills, other targets use .agents/skills. Check your agent supports discovery there.",
                                    )}
                                </p>
                            )}
                            {counts[2] > 1 && counts[1] > 0 && (
                                <label className="st-check">
                                    <input
                                        type="checkbox"
                                        checked={!!v.pairSkills}
                                        onChange={(e) => edit({ pairSkills: e.target.checked })}
                                    />
                                    {msg("Also test each skill with context")}
                                </label>
                            )}
                        </>
                    )}
                </div>
                <div className="st-field">
                    <div className="st-flex st-between">
                        <label htmlFor="lab-checks">
                            <Check />
                            {msg("Success checks")}
                        </label>
                        <span className="st-count">{lines(v.checks).length} / 12</span>
                    </div>
                    <textarea
                        id="lab-checks"
                        value={v.checks}
                        maxLength={3100}
                        onChange={(e) => edit({ checks: e.target.value })}
                        rows={4}
                        placeholder={msg(
                            "One check per line\nCtrl + K\n!requires internet\n?Test suite passes",
                        )}
                    />
                    <span className="st-muted">
                        {msg("One per line. Text must appear. Prefix")} <code>!</code> {msg("to exclude or")}{" "}
                        <code>?</code> {msg("to verify manually.")}
                    </span>
                </div>
                <div className="st-field">
                    <div className="st-flex st-between">
                        <span className="st-flex">
                            <Workflow />
                            {msg("Targets")}
                        </span>
                        <div className="st-switch">
                            <button
                                aria-pressed={!live}
                                onClick={() => {
                                    if (live) setLive(false);
                                }}
                            >
                                {msg("Agents")}
                            </button>
                            <button
                                aria-pressed={live}
                                disabled={!!v.agentProfile}
                                onClick={() => {
                                    if (!live) setLive(true);
                                }}
                            >
                                {msg("Live models")}
                            </button>
                        </div>
                    </div>
                    {example ? (
                        <p className="st-muted">
                            {msg("Two fictional agents with sample replies. Use this setup to try your own.")}
                        </p>
                    ) : (
                        <>
                            <div className="lab-targets">
                                {(live
                                    ? compact
                                        ? v.agents
                                        : [...new Set([...v.agents, ...modelNames.keys()])]
                                    : [...new Set([...agents, ...v.agents])].filter(
                                          (a) => !v.agentProfile || hostOf(a),
                                      )
                                ).map((id) => (
                                    <button
                                        className="st-btn small"
                                        key={id}
                                        aria-pressed={v.agents.includes(id)}
                                        disabled={!v.agents.includes(id) && v.agents.length === 3}
                                        onClick={() => chooseAgent(id)}
                                    >
                                        {v.agents.includes(id) ? <Check /> : <Plus />}
                                        {modelNames.get(id) ?? id}
                                    </button>
                                ))}
                            </div>
                            {!live && (
                                <>
                                    <p className="st-muted">
                                        {msg(
                                            "Run each input separately in your agent and record its output. These labels do not launch an agent.",
                                        )}
                                    </p>
                                    <details className="st-details">
                                        <summary>{msg("Custom agent or version")}</summary>
                                        <p>
                                            {msg(
                                                "Keep the same label across tasks to compare results over time. Select up to three targets.",
                                            )}
                                        </p>
                                        <div className="st-flex lab-skill-name">
                                            <input
                                                aria-label={msg("Custom target")}
                                                maxLength={80}
                                                value={custom}
                                                placeholder={msg("Agent · model · version")}
                                                onChange={(e) => setCustom(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter") addTarget();
                                                }}
                                            />
                                            <button
                                                className="st-btn"
                                                onClick={addTarget}
                                                disabled={
                                                    !custom.trim() ||
                                                    v.agents.length >= 3 ||
                                                    v.agents.some(
                                                        (a) =>
                                                            a.toLowerCase() === custom.trim().toLowerCase(),
                                                    )
                                                }
                                            >
                                                <Plus />
                                                {msg("Add")}
                                            </button>
                                        </div>
                                    </details>
                                </>
                            )}
                            {live && (
                                <p className="st-muted">
                                    {enabled ? (
                                        msg(
                                            "Each selected provider receives the exact trial text. No agent tools or repository access.",
                                        )
                                    ) : (
                                        <>
                                            {msg(
                                                "Live calls are off on this server. Select Agents to record real outputs.",
                                            )}{" "}
                                            <ConnectionsLink />
                                        </>
                                    )}
                                </p>
                            )}
                        </>
                    )}
                    <div className="st-flex st-between">
                        <label htmlFor="repeat">
                            <Braces />
                            {msg("Trials per setup")}
                        </label>
                        <select
                            id="repeat"
                            value={v.repeats}
                            onChange={(e) => edit({ repeats: Number(e.target.value) })}
                        >
                            {[1, 2, 3].map((n) => (
                                <option key={n} value={n}>
                                    {n}×
                                </option>
                            ))}
                        </select>
                    </div>
                    {live && (
                        <p className="st-muted">
                            <Power size={12} /> {msg("No model runs until you confirm the batch.")}
                        </p>
                    )}
                </div>
            </fieldset>
        </section>
    );
}
