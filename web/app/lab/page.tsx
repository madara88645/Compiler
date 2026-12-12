"use client";

import { useEffect, useRef, useState } from "react";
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
import { fromLabel } from "./labels";

const agents = ["Codex", "Claude Code"];
const compilerOrigin = (): Workspace => ({
    ...emptyWorkspace(),
    project: "Compiler",
    repo: "madara88645/Compiler",
});
export default function Lab() {
    const router = useRouter();
    const [input, setInput] = useState(example);
    const [data, setData] = useState<Observations>(sampleReplies);
    const [demo, setDemo] = useState(true);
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
        batchItems.some((t) => !models.some(m => m.id === t.agent));
    const incomplete = plan.find((t) => score(input.checks, data[t.id]) == null);
    const validation = validate(input);
    const hasReplies = Object.values(data).some((o) => o.output.trim());
    const suggestions = demo
        ? [
              "This is a worked example. Choose “Use setup” to replace both fictional agents and clear the sample replies.",
              ...conclusions(input, data),
          ]
        : validation
          ? [
                validation,
                "Use project-specific success checks. Keep them out of the shared prompt when testing what the extra context contributes.",
            ]
          : [
                ...conclusions(input, data),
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
                const starter = task === "compiler" ? compilerTask() : practiceTask(task);
                if (starter)
                    queueMicrotask(() => {
                        setInput(starter);
                        if (task === "compiler") setOrigin(compilerOrigin());
                        setData({});
                        setDemo(false);
                    });
            }
        } catch {
            toast.error("Unable to load the saved experiment.");
        }
        return () => controller.current?.abort();
    }, []);

    function canReplace() {
        return (
            demo ||
            !hasReplies ||
            window.confirm(
                "This will clear the current replies and ratings. Save a snapshot first if you want to keep them. Continue?",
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
        setData(isExample ? sampleReplies() : {});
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
            toast.error(validation);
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
            toast.success("Snapshot saved in Project memory on this device.");
        } catch {
            toast.error("Could not save. Check storage or download the JSON instead.");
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
                    "Replace changed replies and clear their old ratings? Unchanged replies keep their ratings.",
                )
            )
                return;
            setData(mergeReplies(data, imported));
            setModal("");
            toast.success("Imported " + Object.keys(imported).length + " replies.");
        } catch (e) {
            toast.error(e instanceof SyntaxError ? "Invalid JSON." : (e as Error).message);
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
                setError((e as Error).message + " Batch paused. Completed trials are preserved.");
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
            toast.error("Browser storage unavailable. Export your results instead.");
        }
    }
    return (
        <main className="st">
            <StudioHeader name="Agent Lab">
                <button className="st-btn quiet" onClick={() => setModal("guide")}>
                    <BookOpen />
                    Guide
                </button>
                <button
                    className="st-btn quiet"
                    onClick={() => router.push("/workspace#memory")}
                    disabled={busy}
                >
                    <History />
                    History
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
                    initial="Which setup should I keep, and what should I test next?"
                />
            </StudioHeader>
            <div className="st-page">
                <div className="st-intro lab-intro">
                    <div>
                        <h1>Agent Lab</h1>
                        <p>Measure what context and skills add to the same prompt.</p>
                    </div>
                    <div className="st-flex">
                        {demo && (
                            <button
                                className="st-btn"
                                onClick={() => replace(compilerTask(), false, compilerOrigin())}
                            >
                                <GitCompareArrows />
                                Compiler task
                            </button>
                        )}
                        {!demo && (
                            <button
                                className="st-btn"
                                disabled={busy}
                                onClick={() => replace(example(), true)}
                            >
                                Example
                            </button>
                        )}
                        <button className="st-btn primary" disabled={busy} onClick={() => replace(blank())}>
                            <Plus />
                            New experiment
                        </button>
                    </div>
                </div>
                <div className="lab-jump">
                    <a href="#experiment">Setup</a>
                    <a href="#trials">Run trials</a>
                    <a href="#results">Comparison</a>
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
                                        edit({ agents: v ? [choice(models, DEFAULT_WEB_MODEL).id] : agents, nativeSkills: false })
                                    )
                                        setLive(v);
                                }}
                            />
                        </fieldset>
                        <section className="st-card lab-actions st-stack" id="trials">
                            {error && <p role="alert">{error}</p>}
                            <div className="st-flex st-between">
                                <span aria-live="polite">
                                    {demo
                                        ? "Try your own agents"
                                        : `${input.agents.length} targets · ${plan.length} trials`}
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
                                        Stop batch
                                    </button>
                                ) : (
                                    <button
                                        disabled={live && !enabled && !!pending.length}
                                        className="st-btn primary"
                                        onClick={start}
                                    >
                                        {demo
                                            ? "Use setup"
                                            : live && pending.length
                                              ? `Run ${pending.length} calls`
                                              : incomplete
                                                ? live
                                                    ? "Rate replies"
                                                    : "Record outputs"
                                                : "Review trials"}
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
                                        Trial files
                                    </button>
                                    <button className="st-btn quiet" onClick={save}>
                                        <Save />
                                        Save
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
                                        Create task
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
                <Modal title="Confirm model runs" close={() => setModal("")}>
                    <div className="st-stack">
                        <label className="st-field">
                            Calls in this batch · {pending.length} pending
                            <input
                                aria-label="Calls in this batch"
                                type="number"
                                min="1"
                                step="1"
                                max={pending.length}
                                value={callLimit}
                                onChange={(e) => setCallLimit(e.target.value)}
                                placeholder={"All " + pending.length}
                            />
                        </label>
                        <BatchEstimate items={batchItems} models={models} />
                        <p>
                            All inputs below go to the selected providers. Remove private information first.
                            Usage may incur charges. A stopped or failed request can still be billed.
                        </p>
                        <details className="st-details">
                            <summary>Review all inputs</summary>
                            {batchItems.map((t) => (
                                <div key={t.id}>
                                    <strong>
                                        {fromLabel(t.agent)} · {t.condition.label} · {t.repeat}
                                    </strong>
                                    <pre>{t.condition.prompt}</pre>
                                </div>
                            ))}
                        </details>
                        <button className="st-btn primary" onClick={batch} disabled={invalidBatch}>
                            Send {batchItems.length} request{batchItems.length === 1 ? "" : "s"}
                        </button>
                    </div>
                </Modal>
            )}
            {modal === "files" && (
                <Modal title="Trial files" close={() => setModal("")}>
                    <div className="st-stack">
                        <p>
                            Download a JSON plan with exact inputs and any replies. Treat it as private. For
                            agent runs, fill in each output and optional usage fields. Keep the prompts and
                            trial IDs intact.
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
                            Download JSON plan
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
                                    Download trial kit
                                </button>
                                <p>
                                    One folder per trial, with a clean input and any project files. Keep the
                                    kit outside the repository. Save this experiment before leaving to run
                                    your agents.
                                </p>
                                <button className="st-btn quiet" onClick={save}>
                                    <Save />
                                    Save experiment
                                </button>
                            </>
                        )}
                        {!live && (
                            <label className="st-btn file-action">
                                <Upload />
                                Import recorded replies
                                <input
                                    aria-label="Import recorded replies"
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
                            Download experiment backup
                        </button>
                        <p className="st-muted">
                            Backups include your manual ratings, setup and any project notes. Keep them
                            private. Restore from Project memory → Saved sessions.
                        </p>
                    </div>
                </Modal>
            )}
            {modal === "guide" && (
                <Guide
                    turkish={input.project === "Compiler" || /[ğışçöü]/i.test(input.prompt)}
                    close={() => setModal("")}
                    start={
                        demo
                            ? () => {
                                  setModal("");
                                  replace(compilerTask(), false, compilerOrigin());
                              }
                            : undefined
                    }
                />
            )}
        </main>
    );
}
