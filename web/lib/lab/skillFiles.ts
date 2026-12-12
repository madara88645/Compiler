import type { Skill } from "./experiment";

export type SkillFile = { path: string; content: string };

/** Only known project skill directories are allowed. A pasted name is never a path. */
export function skillDocuments(skills: Skill[], agent: string) {
    const dir = /^claude(?:\s|$)/i.test(agent.trim())
        ? ".claude"
        : /^(?:github )?copilot(?:\s|$)/i.test(agent.trim())
          ? ".github"
          : ".agents";
    const used = new Set<string>();
    return skills.map((s, i) => {
        const source = s.text.trim().replace(/\r\n/g, "\n");
        const header = source.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
        const description = header?.[1]
            .match(/^description:[ \t]*([^\n]+)$/m)?.[1]
            ?.trim()
            .replace(/^["']|["']$/g, "");
        const pasted = header?.[1].match(/^name:[ \t]*(["']?)([a-z0-9-]+)\1\s*$/m)?.[2];
        const clean = (pasted || s.name)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .slice(0, 48)
            .replace(/^-|-$/g, "");
        const generic = !clean || ["skill-1", "project-skill", "skill-md"].includes(clean);
        const safeOriginal =
            pasted &&
            pasted.length <= 64 &&
            /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(pasted) &&
            !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(pasted);
        const base = safeOriginal ? pasted : generic ? "project-check" : "project-" + clean;
        let name = base;
        let suffix = i + 1;
        while (used.has(name)) name = base.slice(0, 60).replace(/-+$/, "") + "-" + suffix++;
        used.add(name);
        const body = source.slice(header?.[0].length ?? 0).trim();
        const hint =
            description && /^[\p{L}\p{N} ]/u.test(description)
                ? description
                : "Use " + s.name + " when working on this project task.";
        const content =
            name === pasted && description
                ? source + "\n"
                : `---\nname: ${name}\ndescription: ${JSON.stringify(hint.slice(0, 512))}\n---\n\n${body}\n`;
        return { path: `${dir}/skills/${name}/SKILL.md`, content, body };
    });
}
export function skillFiles(skills: Skill[], agent: string): SkillFile[] {
    return skillDocuments(skills, agent).map(({ path, content }) => ({ path, content }));
}
