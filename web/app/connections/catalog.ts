import { normalizeModels, type Model } from "../components/ConnectedModels";

export type Provider = {
    id: string;
    name: string;
    local: boolean;
    account: string;
    protocol: "chat" | "messages" | "responses";
    keyEnv: string;
    modelsEnv: string;
};
export type Profile = {
    id: string;
    label: string;
    email: string;
    signedIn: boolean;
    sharing: boolean;
    paused: boolean;
};
export type Catalog = {
    personal: boolean;
    providers: Provider[];
    models: Model[];
    plan: { active: string; profiles: Profile[] } | null;
};
type Action =
    | { action: "sign-in"; profile?: string; consent?: boolean }
    | { action: "refresh" | "select" | "sign-out"; profile: string }
    | {
          action: "discover" | "connect" | "disconnect";
          provider: string;
          account?: string;
          key?: string;
          models?: string;
      };

export async function getCatalog(signal?: AbortSignal): Promise<Catalog> {
    const response = await fetch("/connections/catalog", { cache: "no-store", signal });
    const data = response.ok && (await response.json());
    if (!Array.isArray(data?.providers) || !data.providers.length || !Array.isArray(data.models))
        throw Error("Could not read AI connections. Check the API server and retry.");
    return { ...data, models: normalizeModels(data.models) };
}

export async function manage(action: Action): Promise<{
    revoked?: boolean;
    url?: string;
    items?: { id: string; label: string }[];
}> {
    const response = await fetch("/connections/manage", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data)
        throw Error(typeof data?.detail === "string" ? data.detail : "Check the connection and try again.");
    return data;
}

export function setup(p: Provider) {
    const lines = [
        "PROMPTC_LAB_ENABLED=true",
        "PROMPTC_PROVIDERS=" + p.id,
        !p.local && p.keyEnv + "=",
        p.account && p.id.toUpperCase() + "_ACCOUNT=your-resource-id",
        p.id === "custom" && "CUSTOM_BASE_URL=https://your-host.example/v1",
        p.id !== "openrouter" && p.modelsEnv + "=your-model-id",
    ];
    return lines.filter(Boolean).join("\n");
}
