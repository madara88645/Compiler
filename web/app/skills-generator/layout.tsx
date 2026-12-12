import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Skill Generator — Prompt Compiler",
  description:
    "Create a reusable SKILL.md and test when it should activate. Compare outcomes with and without the skill in Agent Lab.",
};

export default function SkillsGeneratorLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
