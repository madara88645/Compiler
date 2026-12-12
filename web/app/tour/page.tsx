"use client";

import { useMessages } from "@/lib/i18n/Language";
import Link from "next/link";
import { ArrowRight, Download } from "lucide-react";
import { StudioHeader } from "../components/Studio";
import TourPlayer from "./TourPlayer";

export default function Tour() {
    const msg = useMessages();
    return (
        <main className="st">
            <StudioHeader name="Product tour">
                <a className="st-btn small" download="prompt-compiler.mp4" href="/tour/compiler.mp4">
                    <Download /> {msg("Download MP4")}
                </a>
            </StudioHeader>
            <div className="st-page tour-page">
                <div className="st-intro">
                    <div>
                        <h1>{msg("What does your agent need?")}</h1>
                        <p>
                            {msg(
                                "Follow one release note through Prompt Compiler. Try it yourself with sample replies.",
                            )}
                        </p>
                    </div>
                    <Link className="st-btn primary" href="/lab">
                        {msg("Try the example")} <ArrowRight />
                    </Link>
                </div>
                <TourPlayer />
            </div>
        </main>
    );
}
