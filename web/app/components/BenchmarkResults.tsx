"use client";

import { useMessages } from "@/lib/i18n/Language";
import { benchmarkReportToMarkdown, type BenchmarkData } from "./benchmarkMarkdown";
import { Copy } from "./Studio";
export type { BenchmarkData } from "./benchmarkMarkdown";

/** Use the same rubric and copy controls as the benchmark page. */
export default function BenchmarkResults({ data }: { data: BenchmarkData }) {
    const msg = useMessages();
    return (
        <div className="st st-flex">
            <Copy
                text={benchmarkReportToMarkdown(data)}
                label={msg("Copy report")}
                successMessage={msg("Copied report as Markdown")}
            />
            <Copy text={data.raw_output} label={msg("Copy raw output")} />
            <Copy text={data.compiled_output} label={msg("Copy compiled output")} />
            {data.compiled_prompt && <Copy text={data.compiled_prompt} label={msg("Copy compiled prompt")} />}
        </div>
    );
}
