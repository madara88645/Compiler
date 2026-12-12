import { useMessages } from "@/lib/i18n/Language";
import { useState } from "react";
import { CircleCheck, ListFilter, Server, ShieldCheck } from "lucide-react";
import { Copy } from "../components/Studio";
import { modelLabel } from "../components/ConnectedModels";
import { manage, setup, type Catalog, type Provider } from "./catalog";

function ServerSetup({ provider }: { provider: Provider }) {
    const msg = useMessages();
    const snippet = setup(provider);
    return (
        <div className="st-stack">
            <div className="st-flex st-between">
                <h3>
                    <Server /> {msg("Server configuration")}
                </h3>
                <Copy text={snippet} label={msg("Copy settings")} />
            </div>
            <pre>{snippet}</pre>
            <ol className="conn-steps">
                <li>
                    {msg(
                        "Open .env in the project root. Add these settings or append {provider} to the existing provider list.",
                        { provider: provider.id },
                    )}
                </li>
                <li>
                    {provider.local ? (
                        msg("Start the model server on this computer.")
                    ) : (
                        <>{msg("Set {key} privately on the server.", { key: provider.keyEnv ?? "" })}</>
                    )}{" "}
                    {provider.account && (
                        <>
                            {msg("Replace your-resource-id with the {account}.", {
                                account: msg(provider.account),
                            })}{" "}
                        </>
                    )}
                    {provider.id === "custom" && msg("Point CUSTOM_BASE_URL at the trusted HTTPS endpoint.")}{" "}
                    {provider.id === "openrouter"
                        ? msg("Leave OPENROUTER_MODELS unset for the built-in catalog.")
                        : msg(
                              "Replace your-model-id with the exact model ID. Separate multiple IDs with commas.",
                          )}
                </li>
                <li>
                    {msg("Restart the API and reload this page. Check one model before running a batch.")}
                </li>
            </ol>
            <p className="st-muted">
                {msg(
                    "A shared server uses the operator’s credentials for all visitors. Enable live calls only behind access controls and set provider spending limits.",
                )}
            </p>
        </div>
    );
}

type Props = {
    provider: Provider;
    data: Catalog;
    reload: () => Promise<void>;
};

export default function ProviderSetup({ provider: p, data, reload }: Props) {
    const msg = useMessages();
    const canConnect = data.personal && p.id !== "custom";
    const [server, setServer] = useState(!canConnect);
    const [key, setKey] = useState("");
    const [account, setAccount] = useState("");
    const missingAccess = (!p.local && !key.trim()) || (!!p.account && !account.trim());
    const [ids, setIds] = useState("");
    const [options, setOptions] = useState<{ id: string; label: string }[]>([]);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const saved = data.models.filter((m) => m.provider === p.id);
    const inSession = saved.some((m) => m.source === "session");

    async function submit(action: "discover" | "connect" | "disconnect") {
        setBusy(true);
        setMessage("");
        try {
            const result = await manage({
                action,
                provider: p.id,
                ...(action !== "disconnect" ? { key: key.trim() } : {}),
                ...(action !== "disconnect" && p.account ? { account: account.trim() } : {}),
                ...(action === "connect" ? { models: ids } : {}),
            });
            if (action === "discover") {
                setOptions(result.items ?? []);
            } else {
                setKey("");
                setAccount("");
                setIds("");
                setOptions([]);
                await reload();
                setMessage(
                    action === "connect"
                        ? "Added to this session. Run a test below to verify access."
                        : "Removed from this session.",
                );
            }
        } catch (error) {
            setMessage((error as Error).message);
        } finally {
            setBusy(false);
        }
    }
    return (
        <section
            className="conn-detail st-stack pc-entry"
            aria-label={msg("{provider} settings", { provider: p.name })}
        >
            <div className="st-flex st-between">
                <div>
                    <h2>{p.name}</h2>
                    <p className="st-muted">
                        {p.protocol === "messages"
                            ? msg("Messages API")
                            : p.protocol === "responses"
                              ? msg("Responses API")
                              : msg("Chat Completions API")}
                        {p.local ? " " + msg("· Local runtime") : " " + msg("· API key")}
                    </p>
                </div>
                {canConnect && (
                    <div className="st-switch">
                        <button aria-pressed={!server} onClick={() => setServer(false)}>
                            {msg("This session")}
                        </button>
                        <button
                            aria-pressed={server}
                            onClick={() => {
                                setKey("");
                                setServer(true);
                            }}
                        >
                            {msg("Server")}
                        </button>
                    </div>
                )}
            </div>
            {!!saved.length && (
                <div className="conn-configured">
                    <strong>
                        <CircleCheck size={15} /> {msg("Configured models")}
                    </strong>
                    <p>{saved.map(modelLabel).join(", ")}</p>
                </div>
            )}
            {server ? (
                <ServerSetup provider={p} />
            ) : (
                <fieldset className="st-stack" disabled={busy}>
                    {p.account && (
                        <label className="st-field">
                            {p.account}
                            <input
                                autoComplete="off"
                                maxLength={63}
                                spellCheck={false}
                                placeholder={msg("ID only, without the URL")}
                                value={account}
                                onChange={(e) => {
                                    setOptions([]);
                                    setAccount(e.target.value);
                                    setMessage("");
                                }}
                            />
                        </label>
                    )}
                    {!p.local && (
                        <label className="st-field">
                            {p.name} {msg("API key")}
                            <input
                                type="password"
                                autoComplete="off"
                                maxLength={4096}
                                spellCheck={false}
                                placeholder={msg("Paste a key for this session")}
                                value={key}
                                onChange={(e) => {
                                    setOptions([]);
                                    setKey(e.target.value);
                                    setMessage("");
                                }}
                            />
                        </label>
                    )}
                    <div className="conn-field">
                        <div className="st-flex st-between">
                            <label htmlFor="provider-models">{msg("Model IDs")}</label>
                            <button
                                className="st-btn small"
                                onClick={() => submit("discover")}
                                disabled={missingAccess}
                            >
                                <ListFilter /> {msg("Load models")}
                            </button>
                        </div>
                        <input
                            id="provider-models"
                            autoComplete="off"
                            spellCheck={false}
                            maxLength={4800}
                            placeholder={
                                p.id === "azure"
                                    ? msg("Azure deployment names, separated by commas")
                                    : msg("One or more IDs, separated by commas")
                            }
                            value={ids}
                            onChange={(e) => setIds(e.target.value)}
                        />
                        {!!options.length && (
                            <select
                                value=""
                                aria-label={msg("Available models")}
                                onChange={(e) => {
                                    const values = ids
                                        .split(",")
                                        .map((s) => s.trim())
                                        .filter(Boolean);
                                    setIds([...new Set([...values, e.target.value])].join(", "));
                                }}
                            >
                                <option value="" disabled>
                                    {msg("Choose from")} {options.length} {msg("models")}
                                </option>
                                {options.map((m) => (
                                    <option key={m.id} value={m.id}>
                                        {m.label}
                                        {m.id !== m.label ? " · " + m.id : ""}
                                    </option>
                                ))}
                            </select>
                        )}
                        <p className="st-muted">
                            {msg(
                                "Load models requests the provider’s catalog. If unavailable, enter the exact text model ID manually.",
                            )}
                        </p>
                    </div>
                    <p className="conn-private">
                        <ShieldCheck size={17} />
                        {p.local
                            ? msg("Start the local runtime and load your model first.")
                            : msg(
                                  "This key stays in the local API’s memory until you disconnect or stop the studio.",
                              )}
                    </p>
                    <div className="st-flex">
                        <button
                            className="st-btn primary"
                            disabled={missingAccess || !ids.trim()}
                            onClick={() => submit("connect")}
                        >
                            {inSession ? msg("Replace session connection") : msg("Add connection")}
                        </button>
                        {inSession && (
                            <button className="st-btn" onClick={() => submit("disconnect")}>
                                {msg("Disconnect")}
                            </button>
                        )}
                    </div>
                    {busy && <p role="status">{msg("Checking provider…")}</p>}
                    {message && <p role="status">{msg(message)}</p>}
                </fieldset>
            )}
        </section>
    );
}
