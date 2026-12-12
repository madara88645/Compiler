import type { Metadata } from "next";
import Connections from "./Connections";
import "./connections.css";

export const metadata: Metadata = {
    title: "AI connections — Prompt Compiler",
    description:
        "Connect a personal ChatGPT plan, an API provider or a local model. Check where each request goes before you send it.",
};

export default function ConnectionsPage() {
    return <Connections />;
}
