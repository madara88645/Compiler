import type { Translate } from "../i18n/messages";

// Condition IDs and exported labels remain stable. Localize only their display,
// keeping names entered by the user intact.
export function conditionLabel(msg: Translate, label: string) {
    const percent = /^(25|50|75)% context( \+ skills)?$/.exec(label);
    if (percent)
        return msg(percent[2] ? "{percent}% context + skills" : "{percent}% context", {
            percent: percent[1],
        });
    if (label.startsWith("Context + ") && !["Context + skills", "Context + profile"].includes(label)) {
        return msg("Context + {name}", { name: label.slice("Context + ".length) });
    }
    return msg(label);
}
