import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Agent Generator — Prompt Compiler",
  description:
    "Define one role, its boundaries and a verifiable outcome. Preview native files for Codex, Claude Code and GitHub Copilot and measure delegation.",
};

export default function AgentGeneratorLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
