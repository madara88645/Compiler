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
