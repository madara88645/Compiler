/** Diagram of the three inputs in the prompt compiler. */
export default function PromptLayers() {
    return (
        <svg aria-hidden="true" viewBox="0 0 340 166" fill="none" className="prompt-art">
            <defs>
                <pattern id="pc-dots" width="14" height="14" patternUnits="userSpaceOnUse">
                    <circle cx="7" cy="7" r="1" fill="#455267" />
                </pattern>
                <radialGradient id="pc-maskfill">
                    <stop offset="0.34" stopColor="white" />
                    <stop offset="1" stopColor="white" stopOpacity="0" />
                </radialGradient>
                <mask id="pc-mask">
                    <ellipse cx="170" cy="83" rx="168" ry="83" fill="url(#pc-maskfill)" />
                </mask>
                {["#8f86ff", "#78b9ef", "#72edc4"].map((color, i) => (
                    <linearGradient key={color} x2="1" y2=".7" id={"pc-layer-" + i}>
                        <stop stopColor={color} stopOpacity=".8" />
                        <stop offset=".6" stopColor={color} stopOpacity=".22" />
                        <stop offset="1" stopColor={color} stopOpacity=".6" />
                    </linearGradient>
                ))}
            </defs>
            <rect width="340" height="166" mask="url(#pc-mask)" fill="url(#pc-dots)" />
            <path
                d="m35 127 239-105M66 21l229 103M57 56l215 99M67 155l219-97"
                stroke="#364056"
                strokeDasharray="3 6"
            />
            {["#8f86ff", "#78b9ef", "#72edc4"].map((color, i) => (
                <g key={color} transform={`translate(170 ${115 - i * 31}) scale(1 .49) rotate(45)`}>
                    <rect
                        width="104"
                        height="104"
                        x="-52"
                        y="-48"
                        rx="11"
                        stroke={color}
                        fill="#0f1722"
                        strokeWidth="1.5"
                    />
                    <rect
                        width="104"
                        height="104"
                        x="-52"
                        y="-52"
                        rx="11"
                        fill={"url(#pc-layer-" + i + ")"}
                        stroke={color}
                        strokeWidth="1.4"
                    />
                </g>
            ))}
            <path
                d="m159 39 21 10-21 10m15 4 19-9"
                stroke="#beffea"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <path d="M170 92v57M97 56v51m146-51v51" stroke="#83bfc8" strokeDasharray="2 4" />
            <g fill="#80eaca">
                <circle cx="77" cy="35" r="2.5" />
                <circle cx="275" cy="94" r="2" />
                <circle cx="48" cy="120" r="2" />
            </g>
        </svg>
    );
}
