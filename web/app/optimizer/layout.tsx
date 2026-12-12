import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Token Optimizer — Prompt Compiler",
  description:
    "Shorten a prompt in the browser, inspect the changes and estimate input costs across repeated requests.",
};

export default function OptimizerLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
