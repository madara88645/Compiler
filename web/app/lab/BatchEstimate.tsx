import { useMessages } from "@/lib/i18n/Language";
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
    const msg = useMessages();
    const groups = estimateBatch(items);
    if (!groups.length) return null;
    if (groups.some((g) => !models.some((m) => m.id === g.id)))
        return (
            <p role="alert">
                {msg("A selected model is no longer listed. Update the experiment before sending.")}
            </p>
        );
    if (groups.some((g) => g.usd === null)) {
        return (
            <div className="st-stack">
                <strong>
                    {items.length} {msg("sequential requests")}
                </strong>
                {groups.map((g) => (
                    <p key={g.id} className="st-muted">
                        {modelLabel(models.find((m) => m.id === g.id)!)} · {g.calls} × · ~
                        {g.input.toLocaleString("en-US")} {msg("input tokens")}
                        {g.usd === null
                            ? " " + msg("· price unavailable")
                            : " · " + msg("USD {price} estimated", { price: formatUsd(g.usd, false) })}
                    </p>
                ))}
                <PlanUsage ids={groups.map((g) => g.id)} />
                <p className="st-muted">
                    {msg(
                        "Estimated input excludes system instructions. Check your account limits before running.",
                    )}
                </p>
            </div>
        );
    }
    const total = groups.reduce((n, g) => n + (g.usd ?? 0), 0);
    return (
        <>
            <p>
                {items.length} {msg("sequential OpenRouter calls · ~")}
                {groups.reduce((n, g) => n + g.input, 0).toLocaleString("en-US")}{" "}
                {msg("input tokens plus system instructions · up to 1,200 output tokens per call.")}
            </p>
            <details className="st-details">
                <summary>
                    {msg("Estimated USD")} {formatUsd(total, false)} {msg("with full-length replies")}
                </summary>
                {groups.map((g) => (
                    <p key={g.id}>
                        {g.model?.label} · {g.calls} × · ~{g.input.toLocaleString("en-US")}{" "}
                        {msg("input tokens total · USD")} {formatUsd(g.usd, false)} {msg("· rates from")}{" "}
                        {g.model?.verifiedAt}
                    </p>
                ))}
                <p className="st-muted">
                    {msg(
                        "Based on UTF-8 bytes ÷ 4 and 1,200 output tokens per call. Excludes system instructions and any extra provider charges. Prices can change. Set a spending limit with the provider.",
                    )}
                </p>
            </details>
        </>
    );
}
