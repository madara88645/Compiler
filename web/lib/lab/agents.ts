import type { SkillFile } from "./skillFiles";

export const HOSTS = { codex: "Codex", claude: "Claude Code", copilot: "GitHub Copilot" };
export type Host = keyof typeof HOSTS;
export type AgentProfile = { name: string; files: Record<Host, SkillFile[]> };

export function hostOf(agent: string): Host | undefined {
    if (/^codex(?:\s|$)/i.test(agent.trim())) return "codex";
    if (/^claude(?:\s|$)/i.test(agent.trim())) return "claude";
    if (/^(?:github )?copilot(?:\s|$)/i.test(agent.trim())) return "copilot";
}

const slug = /^(?!(?:prn|con|aux|nul|com\d|lpt\d)$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function installationFiles(kind: "skill" | "agent", host: Host, files: SkillFile[]) {
    const root =
        host === "codex"
            ? kind === "agent"
                ? ".codex"
                : ".agents"
            : host === "claude"
              ? ".claude"
              : ".github";
    const ext = host === "codex" ? ".toml" : host === "claude" ? ".md" : ".agent.md";
    if (
        !Array.isArray(files) ||
        files.length > 4 ||
        files.some((file) => {
            if (
                !file ||
                typeof file.path !== "string" ||
                typeof file.content !== "string" ||
                !file.content.trim() ||
                file.content.includes("\0") ||
                file.content.length > 48_000
            )
                return true;
            const name = file.path.split("/")[2];
            const base = kind === "skill" ? name : name?.slice(0, -ext.length);
            if (!base || base.length > 64 || !slug.test(base)) return true;
            return (
                file.path !==
                (kind === "skill" ? `${root}/skills/${base}/SKILL.md` : `${root}/agents/${base}${ext}`)
            );
        }) ||
        new Set(files.map((f) => f.path)).size !== files.length
    )
        throw Error("Unexpected installation paths or file contents. No files were saved.");
    return files;
}

export function validProfile(p: AgentProfile) {
    if (!p || !p.files || typeof p.name !== "string" || p.name.length > 64 || !slug.test(p.name))
        return false;
    try {
        return (Object.keys(HOSTS) as Host[]).every((h) => {
            const docs = installationFiles("agent", h, p.files[h]);
            if (!docs.length || docs.length !== p.files.codex.length || docs.length > 2) return false;
            return (
                docs[0].path.split("/")[2].split(".")[0] === p.name &&
                docs.reduce((n, f) => n + f.content.length, 0) <= 40_000
            );
        });
    } catch {
        return false;
    }
}

/** Recheck untrusted imported data at the ZIP boundary. */
export function profileFiles(p: AgentProfile, agent: string) {
    const host = hostOf(agent);
    return host && validProfile(p) ? p.files[host] : [];
}
