import json
from pathlib import Path

import pytest

from scripts.collect_agent_trials import collect


def make_kit(root: Path, key="a0.skills.1"):
    sample = {
        "version": 1,
        "trials": [
            {
                "id": key,
                "prompt": "test",
                "output": "",
                "cost": 1,
                "skillUse": "used",
                "skillEvidence": "old",
                "agent": "Codex",
            }
        ],
    }
    (root / "compiler-trials.json").write_text(json.dumps(sample))
    return root / key


def test_collect_preserves_plan_and_resets_stale_evidence(tmp_path):
    path = make_kit(tmp_path)
    path.mkdir()
    (path / "input.md").write_text("test")
    (path / "output.txt").write_text("Yanıt")
    row = collect(tmp_path)["trials"][0]
    assert row["output"] == "Yanıt" and row["cost"] is None
    assert row["skillUse"] == "unknown" and not row["skillEvidence"]
    assert row["agent"] == "Codex"
    assert "Yanıt" not in (tmp_path / "compiler-trials.json").read_text()
    (path / "input.md").write_text("other")
    with pytest.raises(ValueError, match="Input changed"):
        collect(tmp_path)


def test_collect_rejects_paths_and_missing_files(tmp_path):
    make_kit(tmp_path, "../other")
    with pytest.raises(ValueError, match="ID"):
        collect(tmp_path)
    make_kit(tmp_path)
    with pytest.raises(ValueError, match="No recorded outputs"):
        collect(tmp_path)


def test_kit_rejects_stale_or_misdirected_skill_files(tmp_path):
    path = make_kit(tmp_path)
    path.mkdir()
    (path / "input.md").write_text("test")
    (path / "output.txt").write_text("Result")
    manifest = tmp_path / "compiler-trials.json"
    data = json.loads(manifest.read_text())
    skill = {"path": ".agents/skills/guide/SKILL.md", "content": "Check the guide."}
    data["trials"][0]["files"] = [skill]
    manifest.write_text(json.dumps(data))
    overlay = path / "overlay" / skill["path"]
    overlay.parent.mkdir(parents=True)
    overlay.write_text(skill["content"])
    assert collect(tmp_path)["trials"][0]["output"] == "Result"
    overlay.write_text("A different skill.")
    with pytest.raises(ValueError, match="Skill changed"):
        collect(tmp_path)
    skill["path"] = "../private.txt"
    manifest.write_text(json.dumps(data))
    with pytest.raises(ValueError, match="Invalid project skill path"):
        collect(tmp_path)
