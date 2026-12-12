import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Prompt Benchmark — Prompt Compiler",
  description:
    "Blindly review two recorded replies or compare prompts with a selected model and an independent judge. Check how answer order affects the verdict.",
};

export default function BenchmarkLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
