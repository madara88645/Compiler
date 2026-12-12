import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Projects — Prompt Compiler",
  description: "Manage reusable project briefs for drafting agents, skills and repository instructions.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
