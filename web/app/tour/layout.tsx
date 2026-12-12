import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./tour.css";

export const metadata: Metadata = {
    title: "Product tour — Prompt Compiler",
    description:
        "Follow one release note from a short prompt to a comparison in Agent Lab, then try the same example with no model connection.",
};

export default function TourLayout({ children }: { children: ReactNode }) {
    return children;
}
