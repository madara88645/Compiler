import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, test, vi } from "vitest";
import SecurityAlert from "./SecurityAlert";

const findings = [{ type: "openai_key", original: "sensitive preview", masked: "[hidden]" }];
beforeAll(() => {
    if (!HTMLDialogElement.prototype.showModal)
        HTMLDialogElement.prototype.showModal = function () {
            this.open = true;
        };
    if (!HTMLDialogElement.prototype.close)
        HTMLDialogElement.prototype.close = function () {
            this.open = false;
        };
});
function setup(text = "redacted preview") {
    const onCancel = vi.fn(),
        onProceedRedacted = vi.fn();
    render(
        <SecurityAlert
            findings={findings}
            redactedText={text}
            onProceedRedacted={onProceedRedacted}
            onCancel={onCancel}
        />,
    );
    return { onCancel, onProceedRedacted, dialog: screen.getByRole("dialog") };
}
describe("SecurityAlert", () => {
    test("handles native Escape cancellation and keeps controls inside the modal", () => {
        const { dialog, onCancel } = setup();
        expect(dialog.tagName).toBe("DIALOG");
        fireEvent(dialog, new Event("cancel"));
        expect(onCancel).toHaveBeenCalledOnce();
    });
    test("dismisses a backdrop click but ignores clicks inside", () => {
        const { dialog, onCancel } = setup();
        fireEvent.click(screen.getByText("redacted preview"));
        expect(onCancel).not.toHaveBeenCalled();
        fireEvent.click(dialog);
        expect(onCancel).toHaveBeenCalledOnce();
    });
    test("offers only the redacted text for resubmission", () => {
        const { onProceedRedacted } = setup();
        expect(screen.queryByText("sensitive preview")).toBeNull();
        expect(screen.queryByRole("button", { name: /send original/i })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /Strip Secrets & Proceed/i }));
        expect(onProceedRedacted).toHaveBeenCalledOnce();
    });
    test("does not resubmit when masking was unavailable", () => {
        setup("");
        expect(screen.getByRole("button", { name: /Strip Secrets & Proceed/i })).toBeDisabled();
    });
});
