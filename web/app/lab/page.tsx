"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { initialLanguage } from "@/lib/i18n/locale";
import { Message, useMessages, useLanguage } from "@/lib/i18n/Language";
import { useRouter } from "next/navigation";
import {
    ArrowRight,
    BookOpen,
    Download,
    GitCompareArrows,
    FolderOpen,
    History,
    Plus,
    Save,
    Square,
    Upload,
} from "lucide-react";
import { toast } from "sonner";
import {
    blank,
    conclusions,
    exportPlan,
    importReplies,
    mergeReplies,
    report,
    score,
    trials,
    validate,
    type Condition,
    type Experiment,
    type Observations,
} from "@/lib/lab/experiment";
import { compilerTask, example, practiceTask, sampleReplies } from "@/lib/lab/example";
import { trialKit } from "@/lib/lab/kit";
import { draftQuestions, manualDraft, starterChecks } from "@/lib/lab/advisor";
import { buildPackZip } from "../lib/packZip";
import {
    backupJSON,
    emptyWorkspace,
    handOff,
    identity,
    saveRecord,
    takeBridge,
    toWorkspace,
    type RecordItem,
    type Workspace,
} from "@/lib/lab/records";
import { choice } from "../components/ConnectedModels";
import { DEFAULT_WEB_MODEL } from "../benchmark/modelCatalog";
import { askModel, Assistant, Modal, StudioHeader, useServerFeatures } from "../components/Studio";
import { downloadFile } from "../lib/downloadFile";
import Setup from "./Setup";
import Guide from "./Guide";
import { BatchEstimate } from "./BatchEstimate";
import BlindReview from "./BlindReview";
import { Results } from "./Results";
import { TrialPanel } from "./TrialPanel";
import { conditionLabel, fromLabel } from "./labels";

const agents = ["Codex", "Claude Code"];
const compilerOrigin = (): Workspace => ({
    ...emptyWorkspace(),
    project: "Compiler",
    repo: "madara88645/Compiler",
});
export default function Lab() {
    const msg = useMessages();
    const router = useRouter();
    const { language } = useLanguage();
    const [draft, setInput] = useState(blank);
    const [observations, setData] = useState<Observations>({});
    const [demo, setDemo] = useState(true);
    // The built-in example can follow the UI. Real drafts and replies stay verbatim.
    const input = useMemo(() => (demo ? example(language) : draft), [demo, language, draft]);
    const data = useMemo(
        () => (demo ? sampleReplies(language) : observations),
        [demo, language, observations],
    );
    const [live, setLive] = useState(false);
    const [origin, setOrigin] = useState<Workspace>();
    const [selected, select] = useState("");
    const [modal, setModal] = useState<"batch" | "guide" | "files" | "">("");
    const [busy, setBusy] = useState(false);
    const [callLimit, setCallLimit] = useState("");
    const [error, setError] = useState("");
    const [version, resetEditor] = useState(0);
    const controller = useRef<AbortController | null>(null);
    const importVersion = useRef(0);
    useEffect(
        () => () => {
            importVersion.current++;
        },
        [modal, input, data],
    );
    const { enabled, models } = useServerFeatures();
    const plan = trials(input);
    const pending = plan.filter((t) => !data[t.id]?.output.trim());
    const batchSize = callLimit ? Number(callLimit) : pending.length;
    const batchItems = pending.slice(0, batchSize);
    const invalidBatch =
        !Number.isInteger(batchSize) ||
        batchSize < 1 ||
        batchSize > pending.length ||
        batchItems.some((t) => !models.some((m) => m.id === t.agent));
    const incomplete = plan.find((t) => score(input.checks, data[t.id]) == null);
    const validation = msg(validate(input));
    const hasReplies = Object.values(data).some((o) => o.output.trim());
    const suggestions = demo
        ? [
              "This is a worked example. Choose “Use setup” to replace both fictional agents and clear the sample replies.",
              ...conclusions(input, data, msg),
          ]
        : validation
          ? [
                validation,
                "Use project-specific success checks. Keep them out of the shared prompt when testing what the extra context contributes.",
            ]
          : [
                ...conclusions(input, data, msg),
                input.repeats === 1
                    ? "Repeat each trial to see whether a gain persists."
                    : "Inspect individual replies for variation across trials.",
                input.sweep
                    ? "Compare the shorter excerpt against full context before choosing the budget."
                    : "Test a shorter context to measure whether the extra text earns its cost.",
            ];
    useEffect(() => {
        try {
            const loaded = takeBridge("lab");
            if (loaded?.to === "lab")
                queueMicrotask(() => {
                    setInput(loaded.input);
                    setData(loaded.observations ?? {});
                    setDemo(false);
                    setOrigin(loaded.origin);
                    setLive(
                        loaded.live ??
                            Object.values(loaded.observations ?? {}).some((o) => o.source === "model"),
                    );
                });
            else {
                const task = new URLSearchParams(location.search).get("task");
                const locale = initialLanguage();
                const starter = task === "compiler" ? compilerTask(locale) : practiceTask(task, locale);
                if (starter)
                    queueMicrotask(() => {
                        setInput(starter);
                        if (task === "compiler") setOrigin(compilerOrigin());
                        setData({});
                        setDemo(false);
                    });
            }
        } catch {
            toast.error(<Message>Unable to load the saved experiment.</Message>);
        }
        return () => controller.current?.abort();
    }, []);

    function canReplace() {
        return (
            demo ||
            !hasReplies ||
            window.confirm(
                msg(
                    "This will clear the current replies and ratings. Save a snapshot first if you want to keep them. Continue?",
                ),
            )
        );
    }
    function replace(next: Experiment, isExample = false, project?: Workspace) {
        if (busy || !canReplace()) return;
        setDemo(isExample);
        setInput(next);
        setLive(false);
        setError("");
        setOrigin(project);
        setData({});
        select("");
        resetEditor((i) => i + 1);
    }
    function edit(delta: Partial<Experiment>) {
        if (busy || !canReplace()) return false;
        if (delta.project !== undefined && delta.project !== input.project) {
            setOrigin(undefined);
            delta = { ...delta, boundaries: "" };
        }
        setInput({ ...input, ...(demo ? { agents } : {}), ...delta });
        setDemo(false);
        setData({});
        setError("");
        select("");
        return true;
    }
    function checkReady() {
        if (validation) {
            toast.error(msg(validation));
            return false;
        }
        return true;
    }
    function snapshot(): RecordItem {
        return {
            ...identity(),
            kind: "run",
            title: input.prompt.slice(0, 90),
            project: input.project,
            payload: { input, observations: data, origin, live },
        };
    }
    function save() {
        if (!checkReady() || demo) return;
        try {
            saveRecord(snapshot());
            toast.success(msg("Snapshot saved in Project memory on this device."));
        } catch {
            toast.error(msg("Could not save. Check storage or download the JSON instead."));
        }
    }
    async function load(file?: File) {
        if (!file) return;
        const version = ++importVersion.current;
        try {
            if (file.size > 24_000_000) throw Error("Maximum file size is 24 MB.");
            const json = await file.text();
            if (version !== importVersion.current) return;
            const imported = importReplies(input, json);
            if (
                Object.keys(imported).some(
                    (id) => data[id]?.output.trim() && data[id].output !== imported[id].output,
                ) &&
                !window.confirm(
                    msg(
                        "Replace changed replies and clear their old ratings? Unchanged replies keep their ratings.",
                    ),
                )
            )
                return;
            setData(mergeReplies(data, imported));
            setModal("");
            toast.success(msg("Imported {count} replies.", { count: Object.keys(imported).length }));
        } catch (e) {
            toast.error(msg(e instanceof SyntaxError ? "Invalid JSON." : (e as Error).message));
        }
    }
    async function batch() {
        if (
            busy ||
            !live ||
            !enabled ||
            demo ||
            !checkReady() ||
            invalidBatch ||
            input.nativeSkills ||
            input.agentProfile ||
            controller.current
        )
            return;
        const ctrl = new AbortController();
        controller.current = ctrl;
        setBusy(true);
        setModal("");
        setError("");
        try {
            for (const t of batchItems) {
                if (ctrl.signal.aborted) break;
                const observation = await askModel("trial", t.condition.prompt, t.agent, ctrl.signal);
                if (ctrl.signal.aborted) break;
                setData((old) => ({ ...old, [t.id]: observation }));
            }
        } catch (e) {
            if (!ctrl.signal.aborted)
                setError(msg((e as Error).message) + msg(" Batch paused. Completed trials are preserved."));
        } finally {
            if (controller.current === ctrl) {
                setBusy(false);
                controller.current = null;
            }
        }
    }
    function start() {
        if (demo) {
            replace({ ...input, agents });
            return;
        }
        if (!checkReady()) return;
        if (live && pending.length) {
            setCallLimit("");
            setModal("batch");
            return;
        }
        select(incomplete?.id ?? plan[0].id);
    }
    function workspace(choice?: { agent: string; condition: Condition }) {
        try {
            const w = toWorkspace({ input, observations: data, origin }, choice);
            router.push(handOff({ to: "workspace", workspace: w }));
        } catch {
            toast.error(msg("Browser storage unavailable. Export your results instead."));
        }
    }
    return (
        <main className="st">
            <StudioHeader name="Agent Lab">
                <button className="st-btn quiet" onClick={() => setModal("guide")}>
                    <BookOpen />
                    {msg("Guide")}
                </button>
                <button
                    className="st-btn quiet"
                    onClick={() => router.push("/workspace#memory")}
                    disabled={busy}
                >
                    <History />
                    {msg("History")}
                </button>
                <Assistant
                    models={models}
                    enabled={enabled && !busy}
                    context={JSON.stringify({
                        sample: demo,
                        kind: live ? "text model" : "recorded agent",
                        task: input.prompt,
                        revision: input.compiled,
                        boundaries: input.boundaries,
                        context: input.context,
                        skills: input.skills,
                        checks: input.checks,
                        nativeSkills: !!input.nativeSkills,
                        agentProfile: input.agentProfile?.name,
                        repeats: input.repeats,
                        results: report(input, data).map((r) => ({
                            agent: r.agent,
                            rows: r.rows.map(
                                ({
                                    label,
                                    estimate,
                                    scores,
                                    mean,
                                    passed,
                                    activated,
                                    verified,
                                    totalCost,
                                    inputTokens,
                                    outputTokens,
                                }) => ({
                                    label,
                                    estimate,
                                    scores,
                                    mean,
                                    passed,
                                    activated,
                                    verified,
                                    totalCost,
                                    inputTokens,
                                    outputTokens,
                                }),
                            ),
                        })),
                    })}
                    actions={
                        busy || !input.prompt.trim()
                            ? []
                            : [
                                  {
                                      name: "Draft checks",
                                      question: draftQuestions.checks,
                                      button: input.checks.trim() ? "Replace checks" : "Add checks",
                                      local: starterChecks(input.prompt),
                                      apply: (text) => {
                                          const checks = manualDraft(text);
                                          if (!checks)
                                              throw Error(
                                                  "Use 1–12 brief checks, each under 251 characters.",
                                              );
                                          return edit({ checks });
                                      },
                                  },
                                  {
                                      name: "Revise prompt",
                                      question: draftQuestions.prompt,
                                      button: "Set revised prompt",
                                      apply: (text) => edit({ compiled: text }),
                                  },
                                  ...(input.context.trim()
                                      ? [
                                            {
                                                name: "Shorten context",
                                                question: draftQuestions.context,
                                                button: "Replace context",
                                                apply: (text: string) => edit({ context: text }),
                                            },
                                        ]
                                      : []),
                                  ...(input.skills.filter((s) => s.text.trim()).length < 3
                                      ? [
                                            {
                                                name: "Draft skill",
                                                question: draftQuestions.skill,
                                                button: "Add skill",
                                                apply: (text: string) => {
                                                    const skills = input.skills.filter((s) => s.text.trim());
                                                    return edit({
                                                        skills: [
                                                            ...skills,
                                                            { name: "Draft " + (skills.length + 1), text },
                                                        ],
                                                    });
                                                },
                                            },
                                        ]
                                      : []),
                              ]
                    }
                    tips={suggestions}
                    initial={msg("Which setup should I keep, and what should I test next?")}
                />
            </StudioHeader>
            <div className="st-page">
                <div className="st-intro lab-intro">
                    <div>
                        <h1>{msg("Agent Lab")}</h1>
                        <p>{msg("Measure what context and skills add to the same prompt.")}</p>
                    </div>
                    <div className="st-flex">
                        {demo && (
                            <button
                                className="st-btn"
                                onClick={() => replace(compilerTask(language), false, compilerOrigin())}
                            >
                                <GitCompareArrows />
                                {msg("Compiler task")}
                            </button>
                        )}
                        {!demo && (
                            <button className="st-btn" disabled={busy} onClick={() => replace(blank(), true)}>
                                {msg("Example")}
                            </button>
                        )}
                        <button
                            className="st-btn primary"
                            disabled={busy}
                            onClick={() =>
                                replace({ ...blank(), skills: [{ name: msg("Skill 1"), text: "" }] })
                            }
                        >
                            <Plus />
                            {msg("New experiment")}
                        </button>
                    </div>
                </div>
                <div className="lab-jump">
                    <a href="#experiment">{msg("Setup")}</a>
                    <a href="#trials">{msg("Run trials")}</a>
                    <a href="#results">{msg("Comparison")}</a>
                </div>
                <div className="lab-grid" id="experiment">
                    <div className="st-stack">
                        <fieldset disabled={busy}>
                            <Setup
                                key={version}
                                value={input}
                                models={models}
                                edit={edit}
                                live={live}
                                enabled={enabled}
                                example={demo}
                                setLive={(v) => {
                                    if (
                                        !input.agentProfile &&
                                        edit({
                                            agents: v ? [choice(models, DEFAULT_WEB_MODEL).id] : agents,
                                            nativeSkills: false,
                                        })
                                    )
                                        setLive(v);
                                }}
                            />
                        </fieldset>
                        <section className="st-card lab-actions st-stack" id="trials">
                            {error && <p role="alert">{msg(error)}</p>}
                            <div className="st-flex st-between">
                                <span aria-live="polite">
                                    {demo
                                        ? msg("Try your own agents")
                                        : msg("{n} targets · {count} trials", {
                                              n: input.agents.length,
                                              count: plan.length,
                                          })}
                                </span>
                                {busy ? (
                                    <button
                                        className="st-btn"
                                        onClick={() => {
                                            controller.current?.abort();
                                            setError("Stopped. An in-flight request may still be billed.");
                                        }}
                                    >
                                        <Square />
                                        {msg("Stop batch")}
                                    </button>
                                ) : (
                                    <button
                                        disabled={live && !enabled && !!pending.length}
                                        className="st-btn primary"
                                        onClick={start}
                                    >
                                        {demo
                                            ? msg("Use setup")
                                            : live && pending.length
                                              ? msg("Run {count} calls", { count: pending.length })
                                              : incomplete
                                                ? live
                                                    ? msg("Rate replies")
                                                    : msg("Record outputs")
                                                : msg("Review trials")}
                                        <ArrowRight />
                                    </button>
                                )}
                            </div>
                            {!demo && (
                                <div className="st-flex">
                                    <button
                                        className="st-btn quiet"
                                        onClick={() => {
                                            if (checkReady()) setModal("files");
                                        }}
                                        disabled={busy}
                                    >
                                        <FolderOpen />
                                        {msg("Trial files")}
                                    </button>
                                    <button className="st-btn quiet" onClick={save}>
                                        <Save />
                                        {msg("Save")}
                                    </button>
                                    {!busy && (
                                        <BlindReview
                                            input={input}
                                            data={data}
                                            record={(id, o) => setData((prev) => ({ ...prev, [id]: o }))}
                                        />
                                    )}
                                    <button
                                        className="st-btn quiet"
                                        onClick={() => workspace()}
                                        disabled={!input.prompt.trim() || busy}
                                    >
                                        {msg("Create task")}
                                        <ArrowRight />
                                    </button>
                                </div>
                            )}
                        </section>
                    </div>
                    <Results
                        key={version}
                        input={input}
                        data={data}
                        demo={demo}
                        applySetup={workspace}
                        inspect={(id) => {
                            if (checkReady()) select(id);
                        }}
                    />
                </div>
            </div>
            {selected && (
                <TrialPanel
                    input={input}
                    data={data}
                    selected={selected}
                    select={select}
                    demo={demo}
                    live={live}
                    busy={busy}
                    record={(id, o) => setData((prev) => ({ ...prev, [id]: o }))}
                />
            )}
            {modal === "batch" && (
                <Modal title={msg("Confirm model runs")} close={() => setModal("")}>
                    <div className="st-stack">
                        <label className="st-field">
                            {msg("Calls in this batch ·")} {pending.length} {msg("pending")}
                            <input
                                aria-label={msg("Calls in this batch")}
                                type="number"
                                min="1"
                                step="1"
                                max={pending.length}
                                value={callLimit}
                                onChange={(e) => setCallLimit(e.target.value)}
                                placeholder={msg("All {count}", { count: pending.length })}
                            />
                        </label>
                        <BatchEstimate items={batchItems} models={models} />
                        <p>
                            {msg(
                                "All inputs below go to the selected providers. Remove private information first. Usage may incur charges. A stopped or failed request can still be billed.",
                            )}
                        </p>
                        <details className="st-details">
                            <summary>{msg("Review all inputs")}</summary>
                            {batchItems.map((t) => (
                                <div key={t.id}>
                                    <strong>
                                        {fromLabel(t.agent)} · {conditionLabel(msg, t.condition.label)} ·{" "}
                                        {t.repeat}
                                    </strong>
                                    <pre>{t.condition.prompt}</pre>
                                </div>
                            ))}
                        </details>
                        <button className="st-btn primary" onClick={batch} disabled={invalidBatch}>
                            {msg(batchItems.length === 1 ? "Send {count} request" : "Send {count} requests", {
                                count: batchItems.length,
                            })}
                        </button>
                    </div>
                </Modal>
            )}
            {modal === "files" && (
                <Modal title={msg("Trial files")} close={() => setModal("")}>
                    <div className="st-stack">
                        <p>
                            {msg(
                                "Download a JSON plan with exact inputs and any replies. Treat it as private. For agent runs, fill in each output and optional usage fields. Keep the prompts and trial IDs intact.",
                            )}
                        </p>
                        <button
                            className="st-btn"
                            onClick={() =>
                                downloadFile(
                                    JSON.stringify(exportPlan(input, data), null, 2),
                                    "compiler-trials.json",
                                    "application/json",
                                )
                            }
                        >
                            <Download />
                            {msg("Download JSON plan")}
                        </button>
                        {!live && (
                            <>
                                <button
                                    className="st-btn"
                                    onClick={() =>
                                        downloadFile(
                                            buildPackZip(trialKit(input, data)),
                                            "compiler-agent-trials.zip",
                                        )
                                    }
                                >
                                    <Download />
                                    {msg("Download trial kit")}
                                </button>
                                <p>
                                    {msg(
                                        "One folder per trial, with a clean input and any project files. Keep the kit outside the repository. Save this experiment before leaving to run your agents.",
                                    )}
                                </p>
                                <button className="st-btn quiet" onClick={save}>
                                    <Save />
                                    {msg("Save experiment")}
                                </button>
                            </>
                        )}
                        {!live && (
                            <label className="st-btn file-action">
                                <Upload />
                                {msg("Import recorded replies")}
                                <input
                                    aria-label={msg("Import recorded replies")}
                                    type="file"
                                    accept=".json"
                                    onChange={(e) => {
                                        void load(e.target.files?.[0]);
                                        e.target.value = "";
                                    }}
                                />
                            </label>
                        )}
                        <button
                            className="st-btn"
                            onClick={() =>
                                downloadFile(
                                    backupJSON([snapshot()]),
                                    "compiler-experiment.json",
                                    "application/json",
                                )
                            }
                        >
                            <Download />
                            {msg("Download experiment backup")}
                        </button>
                        <p className="st-muted">
                            {msg(
                                "Backups include your manual ratings, setup and any project notes. Keep them private. Restore from Project memory → Saved sessions.",
                            )}
                        </p>
                    </div>
                </Modal>
            )}
            {modal === "guide" && (
                <Guide
                    language={language}
                    close={() => setModal("")}
                    start={
                        demo
                            ? (locale) => {
                                  setModal("");
                                  replace(compilerTask(locale), false, compilerOrigin());
                              }
                            : undefined
                    }
                />
            )}
        </main>
    );
}
