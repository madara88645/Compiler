import { expect, it } from "vitest";
import { formatUsd } from "./money";

it("keeps measured, tiny, absent and zero costs distinct", () => {
    expect(formatUsd(0)).toBe("$0");
    expect(formatUsd(0.00000017)).toBe("$0.00000017");
    expect(formatUsd(1e-10)).toBe("<$0.00000001");
    expect(formatUsd(0.03, false)).toBe("0.03");
    expect(formatUsd(1280.555)).toBe("$1,280.555");
    for (const unknown of [undefined, null, NaN, -0.002, Infinity]) expect(formatUsd(unknown)).toBe("—");
});
