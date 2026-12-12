import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "Review center — Prompt Compiler",
    description:
        "Compare overlapping changes across pull requests and verify scope and acceptance evidence against a task agreement.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
    return children;
}
