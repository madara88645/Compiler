"use client";

import { useMessages } from "@/lib/i18n/Language";
import { choice, ConnectionsLink, ModelOptions, PlanUsage, type Model } from "./ConnectedModels";
import { getBenchmarkModelById } from "../benchmark/modelCatalog";

type Props = {
    models: Model[];
    engine: "local" | "model";
    setEngine: (engine: "local" | "model") => void;
    model: string;
    setModel: (model: string) => void;
    available: boolean;
    localDetail: string;
};

export default function GenerationEngine({
    engine,
    models,
    setEngine,
    model,
    setModel,
    available,
    localDetail,
}: Props) {
    const msg = useMessages();
    const rate = getBenchmarkModelById(model);
    return (
        <>
            <div className="st-flex st-between">
                <strong>{msg("Engine")}</strong>
                <div className="st-switch">
                    <button
                        type="button"
                        aria-pressed={engine === "local"}
                        onClick={() => setEngine("local")}
                    >
                        {msg("Rules")}
                    </button>
                    <button
                        type="button"
                        aria-pressed={engine === "model"}
                        onClick={() => setEngine("model")}
                    >
                        {msg("AI model")}
                    </button>
                </div>
            </div>
            {engine === "model" ? (
                <>
                    <select
                        aria-label={msg("Generation model")}
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                    >
                        <ModelOptions models={models} />
                    </select>
                    <PlanUsage ids={[model]} />
                    {rate && (
                        <p className="st-muted">
                            {msg("USD per million tokens ·")} {rate.inputRatePerMillion} {msg("input ·")}{" "}
                            {rate.outputRatePerMillion} {msg("output")}
                        </p>
                    )}
                    <p className="st-muted">
                        {available ? (
                            msg(
                                "One {provider} request includes the brief and attached context. Provider limits apply.",
                                { provider: choice(models, model)?.providerName ?? model },
                            )
                        ) : (
                            <>
                                {msg(
                                    "Live models are off on this server. Select Rules to generate without a key.",
                                )}{" "}
                                <ConnectionsLink />
                            </>
                        )}
                    </p>
                </>
            ) : (
                <p className="st-muted">
                    {msg("Server rules · No model calls ·")} {msg(localDetail)}
                </p>
            )}
        </>
    );
}
