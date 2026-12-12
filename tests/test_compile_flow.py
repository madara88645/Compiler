"""Check the compile → quality review flow in-process, without a running server."""

from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from api.main import app
from app.compiler import compile_text
from app.heuristics.linter import PromptLinter
from app.optimizer.judge import JudgeAgent
from app.optimizer.models import Candidate
from app.testing.models import TestSuite as PromptSuite

TASK = (
    "Write a Python function that reads a CSV file using pandas, "
    "filters rows where the 'status' column equals 'active', "
    "and exports the result to a JSON file."
)
VAGUE = (
    "Maybe you could sort of look at some data and generally tell me what it means, if that's okay."
)


@pytest.fixture
def local_api():
    with (
        patch("api.routes.compile._get_compiler", side_effect=RuntimeError("offline")),
        TestClient(app) as client,
    ):
        yield client


def test_rules_only_quality_check_skips_the_provider_even_if_configured(local_api):
    with patch("api.routes.compile._get_compiler") as provider:
        response = local_api.post("/validate", json={"text": TASK, "offline_only": True})
    provider.assert_not_called()
    assert response.status_code == 200
    assert response.json()["category_scores"]["clarity"] >= 0


@pytest.mark.parametrize("text", [TASK, VAGUE])
def test_compile_and_review_both_versions(local_api, text):
    result = local_api.post(
        "/compile", json={"text": text, "v2": False, "render_v2_prompts": True, "trace": True}
    )
    assert result.status_code == 200
    compiled = result.json()
    assert compiled["request_id"] and compiled["processing_ms"] >= 0
    for suffix in ("", "_v2"):
        assert isinstance(compiled["ir" + suffix], dict) and compiled["ir" + suffix]
        for field in ("system_prompt", "user_prompt", "plan", "expanded_prompt"):
            assert compiled[field + suffix].strip()
    for prompt in (text, compiled["expanded_prompt_v2"]):
        quality = local_api.post("/validate", json={"text": prompt})
        assert quality.status_code == 200
        report = quality.json()
        assert 0 <= report["score"] <= 100 and report["summary"].strip()
        assert isinstance(report["category_scores"], dict)
        for name in ("strengths", "weaknesses", "suggestions"):
            assert isinstance(report[name], list)
        assert len(report["weaknesses"]) == len(report["suggestions"])


@pytest.mark.parametrize(
    "text",
    [
        "Toplantı notlarını listele. Ece dosyayı gönderecek. Fiyatlar kontrol edilecek. Video önerisi henüz onaylanmadı.",
        "Plan a menu fix. Keep the logo. Preserve desktop behavior.\n\n## Project context\nSidebar.tsx at 390 px.",
        "Review these notes.\n\n## Skill\nKeep dates if supplied.\nLeave unassigned work unassigned.",
        "Propose a test.\n\n## Project context\nVersion 2.0\n\n## Skill\nPreserve the indentation.\n```\n    pass\n```",
    ],
)
def test_compiled_request_keeps_late_constraints_and_attachments_once(local_api, text):
    response = local_api.post(
        "/compile", json={"text": text, "v2": False, "render_v2_prompts": True}
    )
    assert response.status_code == 200
    data = response.json()
    for key in ("user_prompt", "user_prompt_v2"):
        assert data[key].count(text) == 1
        assert data[key].count(text.split(".")[0]) == 1


@pytest.mark.parametrize("empty", ["", "   \t\n  "])
def test_blank_input_is_handled_without_a_provider(local_api, empty):
    assert compile_text(empty) is not None
    result = local_api.post("/compile", json={"text": empty, "v2": False})
    assert result.status_code == 200
    assert result.json()["readiness"]["verdict"] == "noise"
    assert local_api.post("/validate", json={"text": empty}).status_code in (200, 422)


def test_vague_tasks_and_missing_cases_do_not_earn_high_scores(tmp_path):
    lint = PromptLinter().lint(VAGUE)
    assert lint.score < 80 and 0 <= lint.ambiguity_score <= 1
    candidate = Candidate(generation=0, prompt_text=TASK)
    suite = PromptSuite(name="empty", prompt_file="dummy.txt", test_cases=[])
    result = JudgeAgent().evaluate(candidate, suite, base_dir=tmp_path)
    assert result.score == result.passed_count == result.failed_count == 0
