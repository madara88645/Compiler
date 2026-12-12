"use client";

import { benchmarkReportToMarkdown, type BenchmarkData } from "./benchmarkMarkdown";
import { Copy } from "./Studio";
export type { BenchmarkData } from "./benchmarkMarkdown";

/** Use the same rubric and copy controls as the benchmark page. */
export default function BenchmarkResults({ data }: { data: BenchmarkData }) {
    return (
        <div className="st st-flex">
            <Copy
                text={benchmarkReportToMarkdown(data)}
                label="Copy report"
                successMessage="Copied report as Markdown"
            />
            <Copy text={data.raw_output} label="Copy raw output" />
            <Copy text={data.compiled_output} label="Copy compiled output" />
            {data.compiled_prompt && <Copy text={data.compiled_prompt} label="Copy compiled prompt" />}
        </div>
    );
}
