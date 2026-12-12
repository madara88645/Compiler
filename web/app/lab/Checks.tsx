import { useMessages } from "@/lib/i18n/Language";
import { Check, Circle, X } from "lucide-react";
import { assess, type Observation } from "@/lib/lab/experiment";

type Props = {
    checks: string;
    observation?: Observation;
    rate?: (value: Observation) => void;
    manualOnly?: boolean;
};

export function Checks({ checks, observation, rate, manualOnly = false }: Props) {
    const msg = useMessages();
    const verdicts = assess(checks, observation);
    function decide(index: number, value: boolean) {
        if (!observation || !rate) return;
        const decisions = { ...observation.decisions };
        if (decisions[index] === value) delete decisions[index];
        else decisions[index] = value;
        rate({ ...observation, decisions });
    }
    return (
        <div>
            {verdicts.map((c, i) => {
                if (manualOnly && c.kind !== "manual") return null;
                return (
                    <div className="lab-check-row" key={i}>
                        {c.pass === undefined ? (
                            <Circle size={15} />
                        ) : c.pass ? (
                            <Check size={16} color="var(--pc-success)" />
                        ) : (
                            <X size={16} color="var(--pc-danger)" />
                        )}
                        <span>
                            {c.kind === "manual"
                                ? msg("Verify")
                                : c.kind === "exclude"
                                  ? msg("Exclude")
                                  : msg("Include")}{" "}
                            · {c.text}
                        </span>
                        {c.kind === "manual" && !!observation?.output.trim() && rate && (
                            <div role="group" aria-label={c.text} className="st-switch">
                                {[true, false].map((value) => (
                                    <button
                                        key={String(value)}
                                        aria-pressed={c.pass === value}
                                        onClick={() => decide(i, value)}
                                    >
                                        {value ? msg("Pass") : msg("Fail")}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
