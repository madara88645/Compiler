"use client";

import { useMessages } from "@/lib/i18n/Language";
import Link from "next/link";
import { useState } from "react";
import { BENCHMARK_MODELS } from "../benchmark/modelCatalog";

export type Model = {
    id: string;
    provider: string;
    providerName: string;
    label: string;
    source: "server" | "session" | "plan";
};

export const routerModels: Model[] = BENCHMARK_MODELS.map(({ id, label }) => ({
    id,
    label,
    provider: "openrouter",
    providerName: "OpenRouter",
    source: "server",
}));

export function normalizeModels(models: unknown): Model[] {
    if (!Array.isArray(models)) return routerModels;
    return models
        .filter(
            (m) =>
                m &&
                typeof m.id === "string" &&
                typeof m.label === "string" &&
                typeof m.providerName === "string" &&
                typeof m.provider === "string",
        )
        .map((m) => ({
            ...m,
            label: routerModels.find((r) => r.id === m.id)?.label ?? m.label,
        }));
}

export function choice(models: Model[], id: string) {
    return models.find((m) => m.id === id) ?? models[0];
}

export function useModel(models: Model[], initial: string) {
    const [selected, select] = useState<string>();
    return [selected ?? choice(models, initial)?.id ?? initial, select] as const;
}

export function modelLabel(m: Model) {
    return m.id.includes("::")
        ? `${m.providerName} · ${m.label}${m.source === "session" ? " (session)" : ""}`
        : m.label;
}

export function ModelOptions({ models }: { models: Model[] }) {
    return models.map((m) => (
        <option key={m.id} value={m.id}>
            {modelLabel(m)}
        </option>
    ));
}

export function ManageUsage() {
    const msg = useMessages();
    return (
        <a
            className="pc-model-link"
            target="_blank"
            rel="noopener noreferrer"
            href="https://chatgpt.com/settings/usage"
        >
            {msg("Manage usage")}
        </a>
    );
}

export function PlanUsage({ ids }: { ids: string[] }) {
    const msg = useMessages();
    if (!ids.some((id) => id.startsWith("chatgpt."))) return null;
    return (
        <p className="pc-usage-note">
            {msg("Using ChatGPT plan")} <ManageUsage />
        </p>
    );
}

export function ConnectionsLink() {
    const msg = useMessages();
    return (
        <Link className="pc-model-link" href="/connections">
            {msg("AI connections")}
        </Link>
    );
}
