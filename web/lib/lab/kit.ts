import { exportPlan, type Experiment, type Observations } from "./experiment";

/** Export fixed, generated paths only. Never write user-provided paths in ZIP entries. */
export function trialKit(input: Experiment, data: Observations) {
    const plan = exportPlan(input, data);
    const index = plan.trials.map(
        (row) => `- ${row.id} · ${row.agent} · ${row.setup} · repeat ${row.repeat}`,
    );
    const instructions = [
        "# Compiler agent trials",
        "Keep this private kit outside the agent's working tree. Do not share the checks or other trials with the agent.",
        "For each trial use a fresh session in a clean copy of the same repository and commit. Keep tools, permissions, model, installed global skills and settings fixed.",
        "1. If present, review the trial's overlay and copy only its contents, including hidden folders, to the project root before starting. Do not replace existing files. Leave no other trial overlays installed.",
        "2. Give the host only the contents of input.md. Do not name or force a skill or custom agent. Check the trace for discovery and use. A provided file does not prove activation or delegation.",
        "3. Put the final output and test evidence in the trial folder as output.txt. You can use scripts/collect_agent_trials.py in the Compiler repository to collect these files, or edit compiler-trials.json directly. Preserve trial IDs, prompts and overlay files.",
        ...(input.agentProfile
            ? [
                  "Profile trials use a native agent file. The skillUse and skillEvidence fields in those rows record delegation to that agent. Test the same parent with an unchanged model, tools, budget and approval policy. Mark unsupported discovery as unknown.",
              ]
            : []),
        "4. For measured usage, set inputTokens, outputTokens, ms and cost (USD) in the JSON. Leave unknown measurements null. For native trials set skillUse to used, partial, unused or unknown and add a short skillEvidence reference. Unreferenced claims stay unknown.",
        "5. Reopen the same experiment in Agent Lab and import the filled JSON under Trial files. Review manual checks there.",
        "## Run order",
        index.join("\n"),
    ].join("\n\n");
    return [
        { path: "README.md", content: instructions + "\n" },
        { path: "compiler-trials.json", content: JSON.stringify(plan, null, 2) },
        ...plan.trials.flatMap((row) => [
            { path: row.id + "/input.md", content: row.prompt },
            ...(row.files ?? []).map((f) => ({ path: row.id + "/overlay/" + f.path, content: f.content })),
        ]),
    ];
}
