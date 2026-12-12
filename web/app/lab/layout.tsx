import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "Agent Lab — Prompt Compiler",
    description:
        "Compare how prompt revisions, project context and reusable skills affect real agent outputs, model usage and success checks.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
    return children;
}
