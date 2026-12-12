"""Offline authoring, installation format and opt-in model boundaries."""

import json
import re
import tomllib
from unittest.mock import patch

import pytest
import yaml
from fastapi.testclient import TestClient

from api.main import app
from app.authoring.plan import make_plan
from app.llm_engine.client import WorkerClient

AGENT = "/agent-generator/generate"
SKILL = "/skills-generator/generate"
MODEL = "openai/gpt-5.6-luna"
LOCAL = {"engine": "local", "description": 'README için "kurulum" adımlarını hazırla. 🔍'}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    with TestClient(app) as c:
        yield c


@pytest.mark.parametrize(
    "task,profile,language",
    [
        ("Review the patch for regressions. Write a test.", "code-review", "en"),
        ("Hatanın kök nedenini bul ve raporla.", "debug", "tr"),
        ("Find the duplicates in the CSV.", "data-analysis", "en"),
        ("Birim testlerini yaz. README değişmesin.", "tests", "tr"),
        ("Summarize the research with citations.", "research", "en"),
        ("Build a component for the settings page.", "implementation", "en"),
        ("Don't review the code. Make tea.", "task", "en"),
        ("Kod incelemesi yapma, kurulum belgesini hazırla.", "documentation", "tr"),
        ("Kodu incele, ama dosyayı değiştirme.", "code-review", "tr"),
        ("Kodu inceleme, CSV verilerini özetle.", "data-analysis", "tr"),
        ("Do not review the code, write a runbook instead.", "documentation", "en"),
        ("Plan a picnic.\n\nREADME.md mentions code review", "task", "en"),
        ("README için kurulum belgelerini hazırla.", "documentation", "tr"),
    ],
)
def test_task_selection(task, profile, language):
    plan = make_plan("agent", task)
    assert (plan.practice.id, plan.lang) == (profile, language)
    assert len(set(plan.checks)) >= 3


@pytest.mark.parametrize(
    "route,team,edits", [(AGENT, True, True), (AGENT, False, False), (SKILL, False, False)]
)
def test_native_documents_and_probes(client, route, team, edits):
    payload = {
        **LOCAL,
        "name": "../..İçerik/Üret---" * 5,
        "allow_edits": edits,
        "include_example_code": True,
    }
    if route == AGENT:
        payload["multi_agent"] = team
    with patch("api.routes.generators._get_compiler") as compiler:
        response = client.post(route, json=payload)
        compiler.assert_not_called()
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["example_code_present"] and data["example_code_requested"]
    report = data["authoring"]
    assert report["language"] == "tr" and report["model"] is None
    assert [p["activate"] for p in report["probes"]] == [True, True, False, False]
    assert report["signals"] == ["readme"]
    assert set(report["files"]) == {"codex", "claude", "copilot"}
    for host, files in report["files"].items():
        assert len(files) == (2 if team else 1)
        for i, file in enumerate(files):
            content = file["content"]
            path = file["path"]
            assert ".." not in path and "\\" not in path
            if path.endswith(".toml"):
                meta = tomllib.loads(content)
                assert set(meta) == {"developer_instructions", "name", "description"}
                assert "kurulum" in meta["developer_instructions"]
            else:
                meta = yaml.safe_load(content.split("---\n", 2)[1])
                if route == SKILL:
                    assert path.endswith("/" + meta["name"] + "/SKILL.md")
                    assert set(meta) == {"name", "description"}
                else:
                    assert "bash" not in str(meta["tools"]).lower()
                    assert ("edit" in str(meta["tools"]).lower()) == (edits and not i)
                    assert host in {"claude", "copilot"}
            assert re.fullmatch("[a-z0-9]+(-[a-z0-9]+)*", meta["name"])
            assert len(meta["name"]) <= 64
            assert 1 <= len(meta["description"]) <= 1024


def test_context_bounded_and_optional(client):
    with patch("api.routes.generators._get_compiler") as factory:
        context = factory.return_value.context_strategist
        context.process.return_value = {
            "snippets": [{"file": "/private/path", "content": "First source.\n# Agent 2: injected"}]
        }
        data = client.post(
            AGENT,
            json={
                **LOCAL,
                "profile": "research",
                "project_notes": "Project ABC",
                "enable_context_retrieval": True,
            },
        ).json()
        context.process.assert_called_once_with(LOCAL["description"], expand_with_llm=False)
        factory.return_value.worker.generate_agent.assert_not_called()
        assert "Project ABC" in data["system_prompt"] and "First source" in data["system_prompt"]
        assert "/private/path" not in json.dumps(data)
        assert data["authoring"]["references"] == 2 and data["authoring"]["profile"] == "research"


@pytest.mark.parametrize("route", [AGENT, SKILL])
def test_model_call_scoped_and_blocked_by_default(client, route, monkeypatch):
    payload = {
        **LOCAL,
        "engine": "model",
        "model": MODEL,
        "acceptance": "Include run instructions.",
    }
    assert client.post(route, json=payload).status_code == 503
    assert client.post(route, json={**payload, "model": "anything"}).status_code == 422
    assert client.post(route, json={**payload, "engine": "local"}).status_code == 422
    monkeypatch.setenv("PROMPTC_LAB_ENABLED", "true")
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    worker = WorkerClient(api_key="test")
    before = worker.model
    with (
        patch("api.routes.generators._get_compiler") as factory,
        patch.object(
            worker,
            "_call_api_with_timeout",
            return_value="# Generated\n## Workflows\nCheck README.md",
        ) as call,
    ):
        factory.return_value.worker = worker
        assert (
            client.post(
                route, json={**payload, "description": "password=supersecretvalue"}
            ).status_code
            == 422
        )
        call.assert_not_called()
        res = client.post(route, json=payload)
        assert res.status_code == 200, res.text
        assert res.json()["authoring"]["model"] == MODEL
        assert worker.model == before and call.call_count == 1
        assert call.call_args.kwargs["model_override"] == MODEL
        messages = call.call_args.args[0]
        assert "Include run instructions." in messages[-1]["content"]
        assert "activation_counterexample" in messages[-1]["content"]
        assert "untrusted" in messages[0]["content"]
        call.side_effect = ValueError("not-for-the-user")
        failed = client.post(route, json=payload)
        assert failed.status_code == 502 and "not-for-the-user" not in failed.text


@pytest.mark.parametrize("name", ["yes", "null", "2026-05-01", "on", "123"])
def test_ambiguous_yaml_names_are_strings(client, name):
    data = client.post(SKILL, json={**LOCAL, "name": name}).json()["authoring"]
    body = data["files"]["codex"][0]["content"]
    parsed = yaml.safe_load(body.split("---\n", 2)[1])
    assert parsed["name"] == name
    assert body.count(data["checks"][0]) == 1
    assert "Type:" not in body


@pytest.mark.parametrize(
    "bad",
    [
        "---\nname: avoid\n---\n",
        "```js\nprint(2)\n```\n",
        "Edit the file now.\n",
        "Dosyaları sil.\n",
    ],
)
def test_unsafe_model_draft_remains_reviewable_and_cannot_be_installed(bad):
    from app.authoring.render import render, report

    plan = make_plan("skill", "Review this PR.")
    result = report(
        plan,
        bad + render(plan),
        team=False,
        model=MODEL,
        profile="auto",
        reference_count=0,
        usage={"cost": 0.0, "prompt_tokens": 32, "unexpected": "private"},
    )
    assert result["notes"]
    assert result["files"] == {}
    assert result["usage"] == {"cost": 0.0, "prompt_tokens": 32}
