"use client";

import { useMessages, useLanguage } from "@/lib/i18n/Language";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Play } from "lucide-react";

const chapters = [
    {
        start: 0,
        title: "Separate the inputs",
        link: "Open Compiler",
        href: "/",
        detail: "The prompt asks for a release note. Context supplies version 2.4 and the Ctrl + K shortcut. The skill sets the writing rules.",
    },
    {
        start: 18,
        title: "Compile with Rules only",
        link: "Open Compiler",
        href: "/",
        detail: "Check the combined instructions before using them. Compare in Agent Lab keeps each input separate, so you can test its effect.",
    },
    {
        start: 26,
        title: "Compare four setups",
        link: "Open Agent Lab",
        href: "/lab",
        detail: "Both fictional agents meet four checks with all inputs. Example B already meets all four with context alone. Repeat with your own replies before drawing conclusions.",
    },
    {
        start: 42,
        title: "Inspect the shorter prompt",
        link: "Open Token Optimizer",
        href: "/optimizer",
        detail: "Review the changes and check that important names, shortcuts and instructions survive. Token counts before a live run are estimates.",
    },
    {
        start: 51,
        title: "Make a reusable skill",
        link: "Open Skill Generator",
        href: "/agentic-coding/skills",
        detail: "Describe a repeatable task, review the skill and check when it should activate. Test the exported files in your target agent.",
    },
    {
        start: 62,
        title: "Choose a connection",
        link: "Open AI connections",
        href: "/connections",
        detail: "The personal studio supports session API keys, local runtimes and eligible ChatGPT accounts. Rules and recorded trials work without a provider.",
    },
];

function timestamp(seconds: number) {
    return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export default function TourPlayer() {
    const msg = useMessages();
    const { language } = useLanguage();
    const video = useRef<HTMLVideoElement>(null);
    const [index, setIndex] = useState(0);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        // Set the initial caption track and follow explicit language changes.
        // Leave the native controls free to turn captions off during playback.
        for (const track of Array.from(video.current?.textTracks ?? [])) {
            if (track.kind === "captions") track.mode = track.language === language ? "showing" : "disabled";
        }
    }, [language]);

    function jump(i: number) {
        const player = video.current;
        setIndex(i);
        if (!player || failed) return;
        player.currentTime = chapters[i].start;
        void player.play().catch(() => {
            // A browser can require an additional gesture on the native controls.
            player.focus();
        });
        if (player.getBoundingClientRect().top < 0) player.scrollIntoView({ block: "center" });
    }
    return (
        <div className="tour-grid">
            <div className="tour-screen">
                <video
                    ref={video}
                    aria-label={msg("Prompt Compiler walkthrough")}
                    controls
                    playsInline
                    poster="/tour/cover.jpg"
                    preload="metadata"
                    width={1920}
                    height={1080}
                    onError={() => setFailed(true)}
                    onTimeUpdate={(e) => {
                        const t = e.currentTarget.currentTime;
                        setIndex(chapters.reduce((last, c, i) => (c.start <= t ? i : last), 0));
                    }}
                >
                    <source src="/tour/compiler.mp4" type="video/mp4" />
                    <track kind="captions" src="/tour/en.vtt" srcLang="en" label="English" default />
                    <track kind="captions" src="/tour/tr.vtt" srcLang="tr" label="Türkçe" />
                </video>
                {failed && (
                    <p role="alert">
                        {msg(
                            "Video unavailable. Use the chapters to read the walkthrough or download the MP4.",
                        )}
                    </p>
                )}
                <div className="tour-details">
                    <p>{msg(chapters[index].detail)}</p>
                    <Link className="st-btn small" href={chapters[index].href}>
                        {msg(chapters[index].link)} <ArrowUpRight />
                    </Link>
                </div>
            </div>
            <section className="st-card tour-chapters" aria-label={msg("Video chapters")}>
                <div className="st-card-head">
                    <h2>{msg("Chapters")}</h2>
                    <span className="st-muted">1:15</span>
                </div>
                {chapters.map(({ start, title }, i) => (
                    <button
                        key={start}
                        aria-current={index === i ? "step" : undefined}
                        onClick={() => jump(i)}
                    >
                        <span>{timestamp(start)}</span>
                        {msg(title)}
                        {index === i && <Play aria-hidden size={13} fill="currentColor" />}
                    </button>
                ))}
                <p className="st-muted">{msg("Silent video · English and Turkish captions")}</p>
            </section>
        </div>
    );
}
