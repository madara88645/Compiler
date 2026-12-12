import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeAll, expect, it } from "vitest";
import PairReview from "./PairReview";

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
function fill(name: string, value: string) {
    fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
}
function start() {
    render(<PairReview initialTask="Describe a command for the CLI." />);
    fill("Original reply", "CLI online");
    fill("Revised reply", "CLI offline");
}

it("keeps recorded replies attached to the original task across tab changes", () => {
    const { rerender } = render(<PairReview initialTask="Write a report." />);
    fill("Original reply", "Report attached.");
    rerender(<PairReview initialTask="Explain how to write a report." />);
    expect(screen.getByRole("textbox", { name: "Original task" })).toHaveValue("Write a report.");
});

it("uses equal weights, rejects duplicates and reports signed differences", () => {
    start();
    fill("One check per line", "CLI\n!cli");
    expect(screen.getByRole("alert")).toHaveTextContent("duplicate");
    fill("One check per line", "CLI\n!online");
    expect(screen.getByText("+50 pp")).toBeVisible();
    fill("One check per line", "CLI\n!offline");
    expect(screen.getByText("-50 pp")).toBeVisible();
});
it("keeps each blind decision attached to the correct reply and invalidates edits", () => {
    start();
    fill("One check per line", "CLI\n? Can be used offline");
    fireEvent.click(screen.getByRole("button", { name: "Blind review" }));
    for (const button of ["Next response", "Show results"]) {
        const dialog = within(screen.getByRole("dialog"));
        expect(dialog.queryByText(/Revised reply|Original reply/)).toBeNull();
        fireEvent.click(
            dialog.getByRole("button", { name: dialog.queryByText("CLI offline") ? "Pass" : "Fail" }),
        );
        fireEvent.click(dialog.getByRole("button", { name: button }));
    }
    expect(screen.getByText("+50 pp")).toBeVisible();
    fill("Original reply", "New answer");
    expect(screen.queryByText("+50 pp")).toBeNull();
    expect(screen.queryByRole("button", { name: /Save replies/ })).toBeNull();
});
