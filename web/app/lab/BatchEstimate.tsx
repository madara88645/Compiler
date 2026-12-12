import { modelLabel, PlanUsage, routerModels, type Model } from "../components/ConnectedModels";
import { formatUsd } from "@/lib/money";
import { tokens, type Trial } from "@/lib/lab/experiment";
import { getBenchmarkModelById } from "../benchmark/modelCatalog";

const outputAllowance = 1_200;

export function estimateBatch(items: Trial[]) {
    const groups = new Map<string, { calls: number; input: number }>();
    for (const t of items) {
        const item = groups.get(t.agent) ?? { calls: 0, input: 0 };
        item.input += tokens(t.condition.prompt);
        item.calls++;
        groups.set(t.agent, item);
    }
    return Array.from(groups, ([id, group]) => {
        const model = getBenchmarkModelById(id);
        const usd = model
            ? (group.input * model.inputRatePerMillion +
                  outputAllowance * group.calls * model.outputRatePerMillion) /
              1_000_000
            : null;
        return { ...group, id, model, usd };
    });
}

export function BatchEstimate({ items, models = routerModels }: { items: Trial[]; models?: Model[] }) {
    const groups = estimateBatch(items);
    if (!groups.length) return null;
    if (groups.some((g) => !models.some((m) => m.id === g.id)))
        return (
            <p role="alert">A selected model is no longer listed. Update the experiment before sending.</p>
        );
    if (groups.some((g) => g.usd === null)) {
        return (
            <div className="st-stack">
                <strong>{items.length} sequential requests</strong>
                {groups.map((g) => (
                    <p key={g.id} className="st-muted">
                        {modelLabel(models.find((m) => m.id === g.id)!)} · {g.calls} × · ~
                        {g.input.toLocaleString("en-US")} input tokens
                        {g.usd === null
                            ? " · price unavailable"
                            : ` · USD ${formatUsd(g.usd, false)} estimated`}
                    </p>
                ))}
                <PlanUsage ids={groups.map((g) => g.id)} />
                <p className="st-muted">
                    Estimated input excludes system instructions. Check your account limits before running.
                </p>
            </div>
        );
    }
    const total = groups.reduce((n, g) => n + (g.usd ?? 0), 0);
    return (
        <>
            <p>
                {items.length} sequential OpenRouter calls · ~
                {groups.reduce((n, g) => n + g.input, 0).toLocaleString("en-US")} input tokens plus system
                instructions · up to 1,200 output tokens per call.
            </p>
            <details className="st-details">
                <summary>Estimated USD {formatUsd(total, false)} with full-length replies</summary>
                {groups.map((g) => (
                    <p key={g.id}>
                        {g.model?.label} · {g.calls} × · ~{g.input.toLocaleString("en-US")} input tokens total
                        · USD {formatUsd(g.usd, false)} · rates from {g.model?.verifiedAt}
                    </p>
                ))}
                <p className="st-muted">
                    Based on UTF-8 bytes ÷ 4 and 1,200 output tokens per call. Excludes system instructions
                    and any extra provider charges. Prices can change. Set a spending limit with the provider.
                </p>
            </details>
        </>
    );
}
