"""Collect local agent responses into an importable Agent Lab JSON file.

Usage: python scripts/collect_agent_trials.py /path/to/unpacked-kit > replies.json
No credentials, external services or dependencies. Never executes an agent.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

TRIAL = re.compile(r"a[0-2]\.[A-Za-z][A-Za-z0-9]{0,20}\.[1-3]")
SKILL_PATH = re.compile(r"\.(?:agents|claude|github)/skills/[a-z0-9-]{1,64}/SKILL\.md")
AGENT_PATH = re.compile(
    r"(?:\.codex/agents/[a-z0-9-]{1,64}\.toml|\.claude/agents/[a-z0-9-]{1,64}\.md|\.github/agents/[a-z0-9-]{1,64}\.agent\.md)"
)


def read_local(path: Path, limit: int) -> str:
    if path.is_symlink() or not path.is_file() or path.stat().st_size > limit:
        raise ValueError(f"Expected a local file under {limit} bytes: {path.name}")
    return path.read_text(encoding="utf-8")


def verify_skills(folder: Path, files: object) -> None:
    """Check the kit matches the plan. This does not establish activation in an agent."""
    if not isinstance(files, list) or len(files) > 3:
        raise ValueError("Invalid trial skill list.")
    if not files and (folder / "overlay").exists():
        raise ValueError(f"Unexpected skill overlay in {folder.name}.")
    for entry in files:
        name = entry.get("path") if isinstance(entry, dict) else None
        if not isinstance(name, str) or not (
            SKILL_PATH.fullmatch(name) or AGENT_PATH.fullmatch(name)
        ):
            raise ValueError("Invalid project skill path.")
        path = folder
        for part in ("overlay", *name.split("/")):
            path = path / part
            if path.is_symlink():
                raise ValueError("Skill paths must not contain symbolic links.")
        content = entry.get("content")
        if not isinstance(content, str) or read_local(path, 160_000) != content.replace(
            "\r\n", "\n"
        ):
            raise ValueError(f"Skill changed for {folder.name}. Restore the original skill.")


def collect(directory: Path) -> dict:
    plan = json.loads(read_local(directory / "compiler-trials.json", 24_000_000))
    if (
        not isinstance(plan, dict)
        or plan.get("version") != 1
        or not isinstance(plan.get("trials"), list)
    ):
        raise ValueError("Use the original compiler-trials.json from an Agent Lab kit.")
    # 17 setups including three prefixes, plus two optional agent profiles.
    if not 0 < len(plan["trials"]) <= 19 * 3 * 3:
        raise ValueError("Invalid number of trials.")
    seen = set()
    for row in plan["trials"]:
        key = row.get("id") if isinstance(row, dict) else None
        if not isinstance(key, str) or not TRIAL.fullmatch(key) or key in seen:
            raise ValueError("Invalid or repeated trial ID.")
        seen.add(key)
        folder = directory / key
        if folder.is_symlink():
            raise ValueError("Trial folders must not be symbolic links.")
        output = folder / "output.txt"
        if not output.exists():
            continue
        verify_skills(folder, row.get("files", []))
        if read_local(folder / "input.md", 100_000) != str(row.get("prompt", "")).replace(
            "\r\n", "\n"
        ):
            raise ValueError(
                f"Input changed for {key}. Restore the original input or run a new experiment."
            )
        reply = read_local(output, 100_000)
        if not reply.strip() or len(reply.encode("utf-16-le")) // 2 > 24_000:
            raise ValueError(f"Output for {key} needs 1–24,000 characters.")
        if reply != row.get("output"):
            # A replaced response cannot inherit the old trace or cost.
            for field in ("inputTokens", "outputTokens", "ms", "cost", "reviewMinutes"):
                row[field] = None
            if "skillUse" in row:
                row.update(skillUse="unknown", skillEvidence="")
            row["output"] = reply
    if not any(
        isinstance(row.get("output"), str) and row["output"].strip() for row in plan["trials"]
    ):
        raise ValueError("No recorded outputs. Add output.txt in at least one trial folder.")
    return plan


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kit", type=Path, help="Folder containing compiler-trials.json")
    args = parser.parse_args()
    try:
        data = collect(args.kit)
        # ASCII escapes keep redirected JSON portable across Windows console encodings.
        print(json.dumps(data, allow_nan=False))
    except (OSError, ValueError, RecursionError) as error:
        print(f"Cannot collect trials. {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
