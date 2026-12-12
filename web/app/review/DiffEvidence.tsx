import { useMessages } from "@/lib/i18n/Language";
import { ArrowUpRight, ChevronRight, Link2 } from "lucide-react";
import { diffUrl, type PullResult, type scope } from "@/lib/lab/contracts";

type Props = {
    pull: PullResult;
    repo: string | null;
    result: ReturnType<typeof scope>;
    go: (n: number) => void;
};

export default function DiffEvidence({ pull, repo, result, go }: Props) {
    const msg = useMessages();
    const link = (path: string, label: string, anchor?: string) => {
        const href = diffUrl(repo, pull, path, anchor);
        return href ? (
            <a className="review-diff" href={href} target="_blank" rel="noopener noreferrer">
                <code>{label}</code>
                <ArrowUpRight size={13} />
            </a>
        ) : (
            <code>{label}</code>
        );
    };
    const otherEdits = pull.related.filter((r) => !pull.matching?.includes(r.number));
    const related = otherEdits.map((other, i) => (
        <button key={i} className="st-btn review-link" onClick={() => go(other.number)}>
            <Link2 />#{other.number} · {other.sameEdit ? msg("Matching changed lines") : msg("Shared file")} ·{" "}
            {other.path}
            <ChevronRight />
        </button>
    ));
    return (
        <>
            {pull.matching?.map((n) => (
                <button key={n} className="st-btn review-link" onClick={() => go(n)}>
                    <Link2 />#{n} {msg("· All supplied patches match")}
                    <ChevronRight />
                </button>
            ))}
            {!!pull.reasons.length && (
                <ul className="review-list">
                    {pull.reasons.map((reason, i) => (
                        <li key={i}>{reason}</li>
                    ))}
                </ul>
            )}
            {!!pull.removedDefinitions?.length && (
                <details className="st-details" open>
                    <summary>
                        {msg("Removed definitions ·")}{" "}
                        {pull.removedDefinitions.length === 32 ? "32+" : pull.removedDefinitions.length}
                    </summary>
                    <p className="st-muted">
                        {msg(
                            "Old line numbers from complete patches. Check for moves or renames before assuming behavior was lost.",
                        )}
                    </p>
                    <div className="review-paths">
                        {pull.removedDefinitions.map((item) => (
                            <div key={item.path + "#" + item.symbol}>
                                {link(
                                    item.path,
                                    item.symbol + " · " + item.path + (item.line ? " · −" + item.line : ""),
                                    item.line ? "-" + item.line : undefined,
                                )}
                            </div>
                        ))}
                    </div>
                </details>
            )}
            {related.length > 4 ? (
                <details className="st-details">
                    <summary>
                        {msg("Other overlapping files ·")} {related.length}
                    </summary>
                    <div className="st-stack">{related}</div>
                </details>
            ) : (
                related
            )}
            <div className="review-paths">
                {pull.paths.map((path) => {
                    const tag = result.protectedHits.includes(path)
                        ? "Protected"
                        : result.outside.includes(path)
                          ? "Out of scope"
                          : "";
                    const anchor = pull.anchors?.[path];
                    return (
                        <div key={path} className="st-flex st-between">
                            {link(path, path + (typeof anchor === "string" ? " · " + anchor : ""), anchor)}
                            {tag && <span className="st-chip red">{tag}</span>}
                        </div>
                    );
                })}
            </div>
        </>
    );
}
