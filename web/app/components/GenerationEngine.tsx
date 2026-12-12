"use client";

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
    const rate = getBenchmarkModelById(model);
    return (
        <>
            <div className="st-flex st-between">
                <strong>Engine</strong>
                <div className="st-switch">
                    <button
                        type="button"
                        aria-pressed={engine === "local"}
                        onClick={() => setEngine("local")}
                    >
                        Rules
                    </button>
                    <button
                        type="button"
                        aria-pressed={engine === "model"}
                        onClick={() => setEngine("model")}
                    >
                        AI model
                    </button>
                </div>
            </div>
            {engine === "model" ? (
                <>
                    <select
                        aria-label="Generation model"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                    >
                        <ModelOptions models={models} />
                    </select>
                    <PlanUsage ids={[model]} />
                    {rate && (
                        <p className="st-muted">
                            USD per million tokens · {rate.inputRatePerMillion} input ·{" "}
                            {rate.outputRatePerMillion} output
                        </p>
                    )}
                    <p className="st-muted">
                        {available
                            ? `One ${choice(models, model)?.providerName} request includes the brief and attached context. Provider limits apply.`
                            : <>Live models are off on this server. Select Rules to generate without a key. <ConnectionsLink /></>}
                    </p>
                </>
            ) : (
                <p className="st-muted">Server rules · No model calls · {localDetail}</p>
            )}
        </>
    );
}
