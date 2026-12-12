// Small per-request prices matter when a prompt will be reused many times.
const dollars = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });

export function formatUsd(value: number | null | undefined, symbol = true): string {
    if (value == null || !Number.isFinite(value) || value < 0) return "—";
    const prefix = symbol ? "$" : "";
    if (value > 0 && value < 1e-8) return "<" + prefix + "0.00000001";
    return prefix + dollars.format(value);
}
