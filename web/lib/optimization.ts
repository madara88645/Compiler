import type { BenchmarkModelDefinition } from "@/app/benchmark/modelCatalog";

/** Conservative per-line edits. The prompt never leaves the browser in this mode. */
export type Changes = {
    spaces: number;
    greetings: number;
    blanks: number;
    duplicates: number;
    protected: number;
};
const constraints =
    /\b(?:no|not|never|avoid|must|only|unless|except|without|exactly|asla|sadece|silme|yapma|ekleme|dokunma)\b|yalnızca|değiştirme|[0-9]/iu;
const command = /^(?:python3?|uv|pip|git|npm|npx|pnpm|yarn|bun|cargo|make|docker|go|pytest)\b/iu;
const instruction =
    /^(?:could you please |can you please |please |kindly |lütfen )(?=(?:list|create|give|summarize|provide|write|return|describe|explain|compare|review|draft|analyze|check|generate|inspect|report|extract|açıkla|listele|özetle|incele|karşılaştır|yaz)(?:\s|$))/iu;

export function compress(source: string, trimFiller = true) {
    const changes: Changes = { spaces: 0, greetings: 0, blanks: 0, duplicates: 0, protected: 0 };
    let fence = "",
        inComment = false,
        previous = "",
        blank = false,
        frontmatter = false;
    const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    const output = lines
        .map((row, index) => {
            const eol = row.endsWith("\r\n") ? "\r\n" : row.endsWith("\n") ? "\n" : "";
            const line = row.slice(0, row.length - eol.length);
            const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
            const preserve = () => {
                previous = "";
                blank = false;
                changes.protected++;
                return row;
            };
            if (fence) {
                const trimmed = line.trim();
                if (trimmed.length >= fence.length && [...trimmed].every((c) => c === fence[0])) fence = "";
                return preserve();
            }
            if (index === 0 && line.trim() === "---") {
                frontmatter = true;
                return preserve();
            }
            if (frontmatter) {
                if (line.trim() === "---") frontmatter = false;
                return preserve();
            }
            if (inComment || line.includes("<!--")) {
                inComment = !line.includes("-->");
                return preserve();
            }
            if (marker) {
                fence = marker[1];
                return preserve();
            }
            if (!line.trim()) {
                previous = "";
                if (blank && trimFiller) {
                    changes.blanks++;
                    return "";
                }
                blank = true;
                return row;
            }
            blank = false;
            if (
                /^\s| {2}$|[`"'{}<>/\\|:=\[\]$%#@]|^(?:[-+*~]|[A-Z_]{3,}\b)/.test(line) ||
                constraints.test(line) ||
                command.test(line)
            )
                return preserve();
            let out = line.replace(/(\S)[ \t]{2,}(?=\S)/g, "$1 ");
            if (out !== line) changes.spaces++;
            if (trimFiller) {
                const concise = out.replace(instruction, "");
                if (concise !== out) changes.greetings++;
                out = concise;
                if (previous === out && /^[\p{L} ,.-]{20,}[.!]$/u.test(out)) {
                    changes.duplicates++;
                    return "";
                }
            }
            previous = out;
            return out + eol;
        })
        .join("");
    return { output, changes };
}

export async function counterFor(model?: BenchmarkModelDefinition) {
    if (!model || model.tokenizer === "GPT") {
        try {
            const { countTokens } = await import("gpt-tokenizer/encoding/o200k_base");
            return {
                method: "o200k_base · text only",
                count: (text: string) => countTokens(text, { disallowedSpecial: new Set() }),
            };
        } catch {
            /* Fall back explicitly if the local tokenizer bundle cannot be loaded. */
        }
    }
    return {
        method: "UTF-8 bytes and words · approximate",
        count: (text: string) =>
            text.length
                ? Math.max(
                      1,
                      Math.ceil(new TextEncoder().encode(text).length / 4),
                      text.trim().split(/\s+/).length,
                  )
                : 0,
    };
}

export function sharedPrefix(a: string, b: string): string {
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    if (i > 0 && /[\uD800-\uDBFF]/.test(a[i - 1])) i--;
    return a.slice(0, i);
}

export async function optimizeInBrowser(
    source: string,
    budget: number,
    trimFiller: boolean,
    model?: BenchmarkModelDefinition,
) {
    const { output, changes } = compress(source, trimFiller);
    const { method, count } = await counterFor(model);
    const before = count(source);
    const candidate = count(output);
    const warnings: string[] = [];
    const text = candidate > before ? source : output;
    const after = Math.min(before, candidate);
    if (candidate > before) warnings.push("The candidate used more tokens. The original was kept.");
    if (after > budget)
        warnings.push(
            `The result (${after} tokens) exceeds your ${budget}-token target. Content was kept intact.`,
        );
    if (before === after && candidate === before)
        warnings.push("No token reduction found with these rules. Check long examples or repeated context.");
    if (text !== source && changes.duplicates > 0)
        warnings.push("Review repeated lines before applying. Repetition may be intentional.");
    const rate = (model?.inputRatePerMillion ?? 0) / 1e6;
    return {
        changes,
        stats: {
            text,
            before_chars: source.length,
            after_chars: text.length,
            before_tokens: before,
            after_tokens: after,
            changed: source !== text,
            saved_percent: before ? Math.round(((before - after) * 1000) / before) / 10 : 0,
            provider: "local",
            model: model?.id ?? "offline",
            source_language: "unknown",
            tokenizer_method: method,
            pricing_known: !!model,
            token_count_is_estimate: true,
            estimated_input_cost_usd: before * rate,
            estimated_optimized_input_cost_usd: after * rate,
            estimated_output_cost_usd: after * rate,
            estimated_savings_usd: (before - after) * rate,
            optimizer_provider: "local",
            optimizer_model: "offline",
            pricing_verified_at: model?.verifiedAt ?? null,
            context_length: model?.contextLength ?? null,
            warnings,
        },
    };
}
