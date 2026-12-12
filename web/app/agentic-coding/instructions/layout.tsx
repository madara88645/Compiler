import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Review instructions — Prompt Compiler",
  description: "Inspect project instructions and prepare a review for the selected repository.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
