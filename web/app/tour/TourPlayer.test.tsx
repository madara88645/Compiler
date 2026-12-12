import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import TourPlayer from "./TourPlayer";

afterEach(() => vi.restoreAllMocks());

describe("the product tour", () => {
    it("opens without autoplay, offers both caption languages and seeks by chapter", () => {
        const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
        render(<TourPlayer />);
        const video = screen.getByLabelText("Prompt Compiler walkthrough") as HTMLVideoElement;
        expect(video.autoplay).toBe(false);
        expect(video.querySelector("source")).toHaveAttribute("src", "/tour/compiler.mp4");
        expect([...video.querySelectorAll("track")].map((track) => track.getAttribute("srclang"))).toEqual([
            "en",
            "tr",
        ]);
        expect(play).not.toHaveBeenCalled();
        const compare = screen.getByRole("button", { name: /Compare four setups/ });
        fireEvent.click(compare);
        expect(video.currentTime).toBe(26);
        expect(play).toHaveBeenCalledOnce();
        expect(compare).toHaveAttribute("aria-current", "step");
        expect(screen.getByText("Open Agent Lab")).toHaveAttribute("href", "/lab");
        video.currentTime = 63;
        fireEvent.timeUpdate(video);
        expect(screen.getByText("Open AI connections")).toHaveAttribute("href", "/connections");
    });

    it("keeps chapter instructions and tool links available when playback fails", () => {
        render(<TourPlayer />);
        fireEvent.error(screen.getByLabelText("Prompt Compiler walkthrough"));
        expect(screen.getByRole("alert")).toHaveTextContent("Video unavailable");
        fireEvent.click(screen.getByRole("button", { name: /Make a reusable skill/ }));
        expect(screen.getByText("Open Skill Generator")).toHaveAttribute("href", "/agentic-coding/skills");
    });
});
