import { useMessages } from "@/lib/i18n/Language";
import { ArrowUpRight, LockKeyhole, RefreshCw, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { ManageUsage } from "../components/ConnectedModels";
import { Copy, Modal } from "../components/Studio";
import { manage, type Catalog, type Profile } from "./catalog";

type Props = { data: Catalog; reload: () => Promise<void> };

export default function Plan({ data, reload }: Props) {
    const msg = useMessages();
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState("");
    const [welcome, setWelcome] = useState(false);
    const [disconnect, confirm] = useState<Profile>();
    const profiles = data.plan?.profiles ?? [];
    const active = profiles.find((p) => p.id === data.plan?.active);
    const loaded = data.models.filter((m) => m.source === "plan").length;

    useEffect(() => {
        const url = new URL(window.location.href);
        const result = url.searchParams.get("login");
        if (!data.personal || !result) return;
        url.searchParams.delete("login");
        window.history.replaceState(window.history.state, "", url);
        queueMicrotask(() => {
            if (result === "welcome" && active?.sharing) setWelcome(true);
            if (result === "failed")
                setNotice("Sign-in did not finish. Check your connection and sign in again.");
            if (result === "cancelled")
                setNotice("Sign-in cancelled. Your previous connection is unchanged.");
            if (result === "catalog") setNotice("Signed in. Refresh the model list to continue.");
        });
    }, [data.personal, active?.sharing]);

    async function run(action: "sign-in" | "sign-out" | "select" | "refresh", p?: Profile) {
        setBusy(true);
        setNotice("");
        try {
            if (action === "sign-in") {
                const { url } = await manage({
                    action,
                    profile: p?.id,
                    consent: Boolean(p?.signedIn && !p.sharing),
                });
                if (!url || !/^http:\/\/127\.0\.0\.1:\d+\/continue\/[\w-]+$/.test(url))
                    throw Error("Unable to start sign-in on this computer.");
                window.location.assign(url);
                return;
            }
            if (!p) return;
            const { revoked } = await manage({ action, profile: p.id });
            if (revoked === false)
                setNotice(
                    "Signed out on this computer. Remote sign-out could not be confirmed. Disconnect the app in ChatGPT settings.",
                );
            await reload();
        } catch (error) {
            setNotice((error as Error).message);
            await reload();
        } finally {
            setBusy(false);
        }
    }

    return (
        <section className="st-card conn-plan" aria-labelledby="plan-title">
            <div className="conn-plan-head">
                <div className="conn-plan-text">
                    <h2 id="plan-title">
                        <UserRound /> {msg("ChatGPT plan")}
                    </h2>
                    <p>
                        {msg(
                            "Use your eligible ChatGPT plan or credits for model requests. Your chats stay private.",
                        )}
                    </p>
                </div>
                {data.personal ? (
                    <button disabled={busy} className="st-btn conn-sign-in" onClick={() => run("sign-in")}>
                        <span aria-hidden="true" />
                        {profiles.length ? msg("Add ChatGPT account") : msg("Continue with ChatGPT")}
                    </button>
                ) : (
                    <a
                        href="https://developers.openai.com/siwc/token-sharing-open-source"
                        className="st-btn"
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        {msg("Eligibility")} <ArrowUpRight />
                    </a>
                )}
            </div>
            {!data.personal && (
                <div className="conn-start">
                    <span>
                        <LockKeyhole size={15} />{" "}
                        {msg(
                            "Personal sign-in works on your computer. After setup, start the local studio from the project folder.",
                        )}
                    </span>
                    <div className="st-flex">
                        <code>promptc studio</code>
                        <Copy text="promptc studio" />
                    </div>
                </div>
            )}
            {profiles.map((p) => (
                <div key={p.id} className="conn-profile">
                    <div>
                        <strong>
                            {p.email || "ChatGPT"} · {p.label}
                        </strong>
                        <p className="st-muted">
                            {active?.id === p.id ? msg("Active ·") + " " : ""}
                            {!p.signedIn
                                ? msg("Signed out")
                                : p.paused
                                  ? msg("Usage limit reached")
                                  : !p.sharing
                                    ? msg("Plan access not granted")
                                    : msg("Plan access enabled")}
                            {p.sharing &&
                                active?.id === p.id &&
                                !p.paused &&
                                (loaded
                                    ? " · " + msg("{count} models", { count: loaded })
                                    : " " + msg("· Refresh models to start"))}
                        </p>
                    </div>
                    <div className="st-flex">
                        {p.signedIn && <ManageUsage />}
                        {p.sharing && active?.id !== p.id && (
                            <button className="st-btn" disabled={busy} onClick={() => run("select", p)}>
                                {msg("Use account")}
                            </button>
                        )}
                        {p.sharing && active?.id === p.id && (
                            <button className="st-btn" disabled={busy} onClick={() => run("refresh", p)}>
                                <RefreshCw /> {msg("Refresh models")}
                            </button>
                        )}
                        {!p.sharing && (
                            <button className="st-btn" disabled={busy} onClick={() => run("sign-in", p)}>
                                {p.signedIn ? msg("Enable plan usage") : msg("Continue with ChatGPT")}
                            </button>
                        )}
                        {p.signedIn && (
                            <button className="st-btn quiet" disabled={busy} onClick={() => confirm(p)}>
                                {msg("Sign out")}
                            </button>
                        )}
                    </div>
                </div>
            ))}
            {busy && (
                <p className="st-muted" role="status">
                    {msg("Checking your connection…")}
                </p>
            )}
            {notice && <p role="alert">{msg(notice)}</p>}
            {welcome && (
                <Modal title={msg("You’re using your ChatGPT plan")} close={() => setWelcome(false)}>
                    <div className="st-stack">
                        <p>
                            {msg(
                                "Requests sent to your ChatGPT models use your plan allowance or credits. Choose Rules to work without using your plan.",
                            )}
                        </p>
                        <div className="st-flex st-between">
                            <ManageUsage />
                            <button className="st-btn primary" onClick={() => setWelcome(false)}>
                                {msg("Got it")}
                            </button>
                        </div>
                    </div>
                </Modal>
            )}
            {disconnect && (
                <Modal title={msg("Sign out of ChatGPT?")} close={() => confirm(undefined)}>
                    <p>
                        {msg("This ends the session for")} {disconnect.label}{" "}
                        {msg("on this computer. You can sign in again with the same connection.")}
                    </p>
                    <div className="st-flex conn-modal-actions">
                        <button className="st-btn" onClick={() => confirm(undefined)}>
                            {msg("Cancel")}
                        </button>
                        <button
                            className="st-btn primary"
                            onClick={() => {
                                confirm(undefined);
                                void run("sign-out", disconnect);
                            }}
                        >
                            {msg("Sign out")}
                        </button>
                    </div>
                </Modal>
            )}
        </section>
    );
}
