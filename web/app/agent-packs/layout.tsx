import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Agent Packs — Prompt Compiler",
  description:
    "Prepare and inspect Claude Code project settings, reviewer profiles, workflows and MCP tool templates before installing them.",
};

export default function AgentPacksLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
