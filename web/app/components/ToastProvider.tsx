"use client";

import { Toaster } from "sonner";

export default function ToastProvider() {
    return (
        <Toaster
            position="bottom-right"
            toastOptions={{
                style: {
                    background: "var(--pc-panel)",
                    color: "var(--pc-text)",
                    border: "1px solid var(--pc-border)",
                    fontFamily: "inherit",
                },
            }}
        />
    );
}
