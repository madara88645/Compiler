import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "Project memory — Prompt Compiler",
    description:
        "Resume a project, turn an experiment into a task agreement and export its agent instructions.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
    return children;
}
