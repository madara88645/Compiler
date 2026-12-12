"use client";

import { useMessages } from "@/lib/i18n/Language";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
    ArrowUpRight,
    ArrowRight,
    Check,
    ChevronRight,
    Cpu,
    KeyRound,
    Network,
    RotateCw,
    Search,
} from "lucide-react";
import { askModel, StudioHeader } from "../components/Studio";
import { ModelOptions, PlanUsage, type Model } from "../components/ConnectedModels";
import { getCatalog, type Catalog } from "./catalog";
import Plan from "./Plan";
import ProviderSetup from "./ProviderSetup";

function CheckConnection({ models }: { models: Model[] }) {
    const msg = useMessages();
    const [chosen, set] = useState("");
    const [busy, run] = useState(false);
    const [message, result] = useState("");
    const model = models.find((m) => m.id === chosen) ?? models[0];
    async function check() {
        run(true);
        result("");
        try {
            const reply = await askModel("trial", "Reply with the single word Ready.", model.id);
            result(
                msg("Received a reply from {provider} · {time} ms.", {
                    provider: model.providerName,
                    time: reply.ms ?? "–",
                }) +
                    (reply.output.trim().toLowerCase().replace(/[.!]$/, "") === "ready"
                        ? ""
                        : " " + msg("The reply differed from the requested word.")),
            );
        } catch (e) {
            result(msg((e as Error).message));
        } finally {
            run(false);
        }
    }
    return (
        <section className="st-card st-stack conn-check">
            <div>
                <h2>{msg("Check a model")}</h2>
                <p className="st-muted">
                    {msg("Send “Reply with the single word Ready.” One request to")} {model.providerName}{" "}
                    {msg("may use credits or plan allowance.")}
                </p>
            </div>
            <div className="conn-test">
                <select
                    aria-label={msg("Test model")}
                    disabled={busy}
                    value={model.id}
                    onChange={(e) => {
                        set(e.target.value);
                        result("");
                    }}
                >
                    <ModelOptions models={models} />
                </select>
                <button className="st-btn primary" disabled={busy} onClick={check}>
                    {busy ? msg("Testing…") : msg("Send test")} <ArrowUpRight />
                </button>
            </div>
            <PlanUsage ids={[model.id]} />
            {message && <p role="status">{message}</p>}
        </section>
    );
}

function Providers({ data, reload }: { data: Catalog; reload: () => Promise<void> }) {
    const msg = useMessages();
    const [selected, choose] = useState(data.models.find((m) => m.source !== "plan")?.provider ?? "openai");
    const [filter, search] = useState("");
    const providers = data.providers.filter((p) =>
        `${p.name} ${p.id} ${p.local ? "local" : "api"}`.toLowerCase().includes(filter.toLowerCase().trim()),
    );
    const current = data.providers.find((p) => p.id === selected) ?? data.providers[0];

    return (
        <section className="st-card conn-providers" aria-label={msg("API and local providers")}>
            <div className="conn-nav">
                <div className="conn-heading">
                    <h2>
                        {msg("Providers")} <span className="st-count">{data.providers.length}</span>
                    </h2>
                    <label>
                        <Search size={14} />
                        <input
                            aria-label={msg("Search providers")}
                            placeholder={msg("Search providers")}
                            type="search"
                            value={filter}
                            onChange={(e) => search(e.target.value)}
                        />
                    </label>
                </div>
                <div className="conn-list">
                    {providers.map((p) => {
                        const Icon = p.local ? Cpu : p.id === "custom" ? Network : KeyRound;
                        const isSet = data.models.some((m) => m.provider === p.id);
                        return (
                            <button
                                key={p.id}
                                aria-pressed={current.id === p.id}
                                onClick={() => choose(p.id)}
                            >
                                <Icon size={15} />
                                {p.name}
                                {isSet ? (
                                    <Check aria-label={msg("Configured")} size={15} />
                                ) : (
                                    <ChevronRight size={14} />
                                )}
                            </button>
                        );
                    })}
                    {!providers.length && <p className="st-muted">{msg("No providers match.")}</p>}
                </div>
            </div>
            <select
                className="conn-mobile"
                aria-label={msg("Choose provider")}
                value={current.id}
                onChange={(e) => choose(e.target.value)}
            >
                {data.providers.map((p) => (
                    <option key={p.id} value={p.id}>
                        {p.name}
                    </option>
                ))}
            </select>
            <ProviderSetup key={current.id} provider={current} data={data} reload={reload} />
        </section>
    );
}

export default function Connections() {
    const msg = useMessages();
    const [data, setData] = useState<Catalog>();
    const [error, setError] = useState("");
    async function reload(signal?: AbortSignal) {
        try {
            const next = await getCatalog(signal);
            if (!signal?.aborted) {
                setData(next);
                setError("");
            }
        } catch {
            if (!signal?.aborted) setError("Could not load connections. Check the API and try again.");
        }
    }
    useEffect(() => {
        const controller = new AbortController();
        queueMicrotask(() => {
            if (!controller.signal.aborted) void reload(controller.signal);
        });
        return () => controller.abort();
    }, []);
    return (
        <main className="st">
            <StudioHeader name="AI connections">
                <a
                    className="st-btn small"
                    href="https://github.com/madara88645/Compiler/blob/main/docs/connections.md"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    {msg("Setup guide")} <ArrowUpRight />
                </a>
            </StudioHeader>
            <div className="st-page conn-page">
                <div className="st-intro">
                    <div>
                        <h1>{msg("AI connections")}</h1>
                        <p>
                            {msg("Choose where your prompts go. You can always use Rules without a model.")}
                        </p>
                    </div>
                    {data && (
                        <div className="conn-indicator" data-live={!!data.models.length}>
                            {data.personal ? msg("Personal studio") : msg("Server")} ·{" "}
                            {data.models.length
                                ? msg(data.models.length === 1 ? "{count} model" : "{count} models", {
                                      count: data.models.length,
                                  })
                                : msg("No live models")}
                        </div>
                    )}
                </div>
                {error ? (
                    <div className="st-flex" role="alert">
                        <p>{msg(error)}</p>
                        <button className="st-btn" onClick={() => reload()}>
                            <RotateCw /> {msg("Retry")}
                        </button>
                    </div>
                ) : data ? (
                    <div className="st-stack pc-entry">
                        <Plan data={data} reload={reload} />
                        <Providers data={data} reload={reload} />
                        {data.models.length > 0 && (
                            <CheckConnection
                                key={data.models.map((m) => m.id).join(",")}
                                models={data.models}
                            />
                        )}
                        <div className="st-flex st-between">
                            <p className="st-muted">
                                {msg(
                                    "Model access and limits depend on your account. Requests stay with the selected provider.",
                                )}
                            </p>
                            <Link href="/lab" className="st-btn quiet">
                                {msg("Open Agent Lab")} <ArrowRight />
                            </Link>
                        </div>
                    </div>
                ) : (
                    <p role="status">{msg("Checking connections…")}</p>
                )}
            </div>
        </main>
    );
}
