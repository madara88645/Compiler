import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from scripts.collect_agent_trials import collect

PROMPT = "İş akışını açıkla."


def make_kit(root: Path, key="a0.skills.1"):
    sample = {
        "version": 1,
        "trials": [
            {
                "id": key,
                "prompt": PROMPT,
                "output": "",
                "cost": 1,
                "skillUse": "used",
                "skillEvidence": "old",
                "agent": "Codex",
            }
        ],
    }
    (root / "compiler-trials.json").write_text(
        json.dumps(sample, ensure_ascii=False), encoding="utf-8"
    )
    return root / key


def test_collect_preserves_plan_and_resets_stale_evidence(tmp_path):
    path = make_kit(tmp_path)
    path.mkdir()
    (path / "input.md").write_text(PROMPT, encoding="utf-8")
    (path / "output.txt").write_text("Yanıt", encoding="utf-8")
    row = collect(tmp_path)["trials"][0]
    assert row["output"] == "Yanıt" and row["cost"] is None
    assert row["skillUse"] == "unknown" and not row["skillEvidence"]
    assert row["agent"] == "Codex"
    original = (tmp_path / "compiler-trials.json").read_text(encoding="utf-8")
    assert json.loads(original)["trials"][0]["output"] == ""
    (path / "input.md").write_text("other", encoding="utf-8")
    with pytest.raises(ValueError, match="Input changed"):
        collect(tmp_path)


def test_redirected_json_round_trips_turkish_with_a_windows_console(tmp_path):
    folder = make_kit(tmp_path)
    folder.mkdir()
    (folder / "input.md").write_text(PROMPT, encoding="utf-8")
    (folder / "output.txt").write_text("Yanıt hazır.", encoding="utf-8")
    script = Path(__file__).resolve().parents[1] / "scripts" / "collect_agent_trials.py"
    result = subprocess.run(
        [sys.executable, str(script), str(tmp_path)],
        env={**os.environ, "PYTHONIOENCODING": "cp1252"},
        capture_output=True,
        check=True,
    )
    row = json.loads(result.stdout)["trials"][0]
    assert row["prompt"] == PROMPT
    assert row["output"] == "Yanıt hazır."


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
    (path / "input.md").write_text(PROMPT, encoding="utf-8")
    (path / "output.txt").write_text("Result", encoding="utf-8")
    manifest = tmp_path / "compiler-trials.json"
    data = json.loads(manifest.read_text(encoding="utf-8"))
    skill = {"path": ".agents/skills/guide/SKILL.md", "content": "Check the guide."}
    data["trials"][0]["files"] = [skill]
    manifest.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    overlay = path / "overlay" / skill["path"]
    overlay.parent.mkdir(parents=True)
    overlay.write_text(skill["content"], encoding="utf-8")
    assert collect(tmp_path)["trials"][0]["output"] == "Result"
    overlay.write_text("A different skill.", encoding="utf-8")
    with pytest.raises(ValueError, match="Skill changed"):
        collect(tmp_path)
    skill["path"] = "../private.txt"
    manifest.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ValueError, match="Invalid project skill path"):
        collect(tmp_path)
