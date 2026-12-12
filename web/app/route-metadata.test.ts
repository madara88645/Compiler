import { describe, expect, it } from "vitest";

import { metadata as rootMetadata } from "./layout";
import { metadata as agentGeneratorMetadata } from "./agent-generator/layout";
import { metadata as agentPacksMetadata } from "./agent-packs/layout";
import { metadata as benchmarkMetadata } from "./benchmark/layout";
import { metadata as offlineMetadata } from "./offline/layout";
import { metadata as optimizerMetadata } from "./optimizer/layout";
import { metadata as prSafetyMetadata } from "./pr-safety/layout";
import { metadata as skillsGeneratorMetadata } from "./skills-generator/layout";
import { metadata as labMetadata } from "./lab/layout";
import { metadata as workspaceMetadata } from "./workspace/layout";
import { metadata as reviewMetadata } from "./review/layout";

import { metadata as agentPage } from "./agentic-coding/agents/page";
import { metadata as skillPage } from "./agentic-coding/skills/page";
import { metadata as exportPage } from "./agentic-coding/projects/export/page";
import { metadata as projects } from "./agentic-coding/layout";
import { metadata as instructions } from "./agentic-coding/instructions/layout";

type RouteMetadataCase = {
    descriptionFragment: string;
    metadata: typeof rootMetadata;
    title: string;
};

const ROUTE_CASES: RouteMetadataCase[] = [
    { title: "Projects — Prompt Compiler", metadata: projects, descriptionFragment: "project briefs" },
    {
        title: "Review instructions — Prompt Compiler",
        metadata: instructions,
        descriptionFragment: "project instructions",
    },
    { title: "Agent Lab — Prompt Compiler", metadata: labMetadata, descriptionFragment: "reusable skills" },
    {
        title: "Project memory — Prompt Compiler",
        metadata: workspaceMetadata,
        descriptionFragment: "agent instructions",
    },
    {
        title: "Review center — Prompt Compiler",
        metadata: reviewMetadata,
        descriptionFragment: "pull requests",
    },
    {
        title: "Agent Generator — Prompt Compiler",
        metadata: agentGeneratorMetadata,
        descriptionFragment: "Codex, Claude Code and GitHub Copilot",
    },
    {
        title: "Agent Packs — Prompt Compiler",
        metadata: agentPacksMetadata,
        descriptionFragment: "Claude Code project settings",
    },
    {
        title: "Prompt Benchmark — Prompt Compiler",
        metadata: benchmarkMetadata,
        descriptionFragment: "how answer order affects the verdict",
    },
    {
        title: "Offline Compiler — Prompt Compiler",
        metadata: offlineMetadata,
        descriptionFragment: "redirects to the main Compiler",
    },
    {
        title: "Token Optimizer — Prompt Compiler",
        metadata: optimizerMetadata,
        descriptionFragment: "estimate input costs",
    },
    {
        title: "PR Safety — Prompt Compiler",
        metadata: prSafetyMetadata,
        descriptionFragment: "merge-readiness report",
    },
    {
        title: "Skill Generator — Prompt Compiler",
        metadata: skillsGeneratorMetadata,
        descriptionFragment: "SKILL.md",
    },
];

describe("route metadata", () => {
    it("keeps agent, skill and pack shortcuts consistent with their original routes", () => {
        expect(agentPage).toEqual(agentGeneratorMetadata);
        expect(skillPage).toEqual(skillsGeneratorMetadata);
        expect(exportPage).toEqual(agentPacksMetadata);
        expect(
            new Set([agentPage.title, skillPage.title, exportPage.title, projects.title, instructions.title])
                .size,
        ).toBe(5);
    });

    it("keeps the root brand metadata aligned across document and social fields", () => {
        expect(rootMetadata.title).toBe("Prompt Compiler");
        expect(rootMetadata.description).toBe("Catch weak prompts before you spend an agent run");
        expect(rootMetadata.openGraph?.title).toBe("Prompt Compiler");
        expect(rootMetadata.openGraph?.description).toBe("Catch weak prompts before you spend an agent run");
        expect(rootMetadata.openGraph).toHaveProperty("type", "website");
        expect(rootMetadata.twitter?.title).toBe("Prompt Compiler");
        expect(rootMetadata.twitter?.description).toBe("Catch weak prompts before you spend an agent run");
        expect(rootMetadata.twitter).toHaveProperty("card", "summary_large_image");
    });

    it.each(ROUTE_CASES)(
        "gives $title a route-specific title and product description",
        ({ descriptionFragment, metadata, title }) => {
            expect(metadata.title).toBe(title);
            expect(metadata.title).toMatch(/ — Prompt Compiler$/);
            expect(metadata.description).toEqual(expect.any(String));
            expect(metadata.description).toContain(descriptionFragment);
            expect(metadata.description?.length).toBeGreaterThan(60);
        },
    );
});
