import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Download } from "lucide-react";
import { StudioHeader } from "../components/Studio";
import TourPlayer from "./TourPlayer";
import "./tour.css";

export const metadata: Metadata = {
    title: "Product tour — Prompt Compiler",
    description:
        "Follow one release note from a short prompt to a comparison in Agent Lab, then try the same example with no model connection.",
};

export default function Tour() {
    return (
        <main className="st">
            <StudioHeader name="Product tour">
                <a className="st-btn small" download="prompt-compiler.mp4" href="/tour/compiler.mp4">
                    <Download /> Download MP4
                </a>
            </StudioHeader>
            <div className="st-page tour-page">
                <div className="st-intro">
                    <div>
                        <h1>What does your agent need?</h1>
                        <p>
                            Follow one release note through Prompt Compiler. Try it yourself with sample
                            replies.
                        </p>
                    </div>
                    <Link className="st-btn primary" href="/lab">
                        Try the example <ArrowRight />
                    </Link>
                </div>
                <TourPlayer />
            </div>
        </main>
    );
}
