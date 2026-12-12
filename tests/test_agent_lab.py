from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from api.live import check_input
from api.main import app
from app.compiler import compile_text_v2
from app.heuristics import detect_risk_flags
from app.pr_safety.analyzer import analyze_pr_safety
from app.readiness.analyzer import analyze_readiness
from app.routers.benchmark import _heuristic_judge

MODEL = "openai/gpt-oss-20b"
ENDPOINT = "/benchmark/lab/generate"
REQUEST = {"model": MODEL, "prompt": "write a release note", "purpose": "trial"}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("PROMPTC_LAB_ENABLED", "true")
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    with TestClient(app) as c:
        yield c


@pytest.mark.parametrize("key", [None, "   ", "sk-or-v1-xxxxxxxxxxxx", "sk-or-v1-your-actual-key"])
def test_unconfigured_is_free(client, monkeypatch, key):
    if key is None:
        monkeypatch.delenv("OPENROUTER_API_KEY")
    else:
        monkeypatch.setenv("OPENROUTER_API_KEY", key)
    with patch("api.routes.lab._get_compiler") as factory:
        assert not client.get("/benchmark/lab/status").json()["enabled"]
        assert client.post(ENDPOINT, json=REQUEST).status_code == 503
        factory.assert_not_called()


def test_credential_label_with_long_spacing_and_no_value_is_plain_text():
    check_input("Describe a secret" + (" " * 20_000) + "key.")


def test_provider_counts_without_automatic_retries(client):
    def call(messages, *, usage_sink, **kwargs):
        assert messages[1]["content"] == REQUEST["prompt"]
        assert kwargs["model_override"] == MODEL
        assert kwargs["reject_truncated"]
        usage_sink.update(prompt_tokens=27, completion_tokens=12, cost=0.001)
        return "done"

    worker = MagicMock()
    worker._call_api.side_effect = call
    with patch("api.routes.lab._get_compiler") as factory:
        factory.return_value.worker = worker
        assert client.get("/benchmark/lab/status").json()["enabled"]
        data = client.post(ENDPOINT, json=REQUEST).json()
        assert data["inputTokens"] == 27 and data["cost"] == 0.001 and data["output"] == "done"
        worker._call_api.assert_called_once()
        worker._call_api.side_effect = ValueError("provider internals")
        response = client.post(ENDPOINT, json={**REQUEST, "purpose": "assistant"})
        assert "internals" not in response.text and response.status_code == 502
        assert worker._call_api.call_count == 2


@pytest.mark.parametrize(
    "fields",
    [
        {"model": "made-up"},
        {"prompt": " "},
        {"prompt": "api_key=abcdefghijk"},
        {"prompt": "password \t:  'test-value'"},
        {"prompt": 'SECRET  = "example-value"'},
        {"prompt": "Authorization: Bearer    example-value"},
        {"prompt": "a" * 20001},
        {"purpose": "other"},
    ],
)
def test_reject_invalid_before_generation(client, fields):
    with patch("api.routes.lab._get_compiler") as factory:
        assert client.post(ENDPOINT, json={**REQUEST, **fields}).status_code == 422
        factory.assert_not_called()


@pytest.mark.parametrize(
    "prompt",
    [
        "Projeyi iyileştir.",
        "Arayüzü daha iyi yap.",
        "Uygulamayı hızlandır.",
        "Daha temiz bir tasarım yap.",
    ],
)
def test_turkish_readiness(prompt):
    report = analyze_readiness(prompt, compile_text_v2(prompt, offline_only=True))
    assert report.verdict == "clarify"
    assert report.questions


def test_api_contract_and_prohibition():
    assert "legal" not in detect_risk_flags("Keep the API contract.")
    assert "legal" not in detect_risk_flags("API sözleşmesine dokunma.")
    assert "legal" in detect_risk_flags("API contract and employment contract")
    ir = compile_text_v2("Sadece README.md değişsin. Uygulama koduna dokunma.", offline_only=True)
    assert any(c.origin == "restriction" and "dokunma" in c.text for c in ir.constraints)


def test_docs_and_signed_score():
    assert (
        analyze_pr_safety("docs: setup", "Edit README", ["README.md"], commits_behind=0).verdict
        == "merge"
    )
    assert _heuristic_judge("same", "same")["winner"] == "tie"
    assert _heuristic_judge("# Plan\n- A\n- B", "ok")["winner"] == "A"


def test_daily_cap_and_authorization_precede_provider(client, monkeypatch):
    from api.auth import reset_benchmark_daily_state

    monkeypatch.setenv("BENCHMARK_DAILY_RUN_LIMIT", "1")
    reset_benchmark_daily_state()
    try:
        with patch("api.routes.lab._get_compiler") as factory:
            worker = factory.return_value.worker
            worker._call_api.return_value = "response"
            monkeypatch.setenv("PROMPTC_REQUIRE_API_KEY_FOR_ALL", "true")
            assert client.post(ENDPOINT, json=REQUEST).status_code == 403
            worker._call_api.assert_not_called()
            monkeypatch.delenv("PROMPTC_REQUIRE_API_KEY_FOR_ALL")
            assert client.post(ENDPOINT, json=REQUEST).status_code == 200
            assert client.post(ENDPOINT, json=REQUEST).status_code == 429
            worker._call_api.assert_called_once()
    finally:
        reset_benchmark_daily_state()


def test_assistant_uses_real_client_with_stubbed_transport(client):
    from app.llm_engine.client import WorkerClient
    from types import SimpleNamespace

    # Earlier API tests may already have built the no-credentials singleton.
    worker = WorkerClient(api_key="unit-test-local")
    response = SimpleNamespace(
        choices=[
            SimpleNamespace(finish_reason="stop", message=SimpleNamespace(content="Draft a task"))
        ],
        usage={"prompt_tokens": 12, "completion_tokens": 5, "cost": float("nan")},
    )
    with (
        patch("api.routes.lab._get_compiler", return_value=SimpleNamespace(worker=worker)),
        patch.object(worker.client.chat.completions, "create", return_value=response) as create,
    ):
        result = client.post(ENDPOINT, json={**REQUEST, "purpose": "assistant"})
        assert result.status_code == 200 and result.json()["cost"] is None
        assert result.json()["inputTokens"] == 12
        kwargs = create.call_args.kwargs
        assert kwargs["model"] == MODEL
        assert kwargs["max_tokens"] == 650 and kwargs["timeout"] == 45
        assert "untrusted" in kwargs["messages"][0]["content"]
        response.choices[0].finish_reason = "length"
        assert client.post(ENDPOINT, json=REQUEST).status_code == 502
        assert create.call_count == 2


def test_web_comparison_reserves_three_calls_and_rejects_disabled_or_unsafe_input(
    client, monkeypatch
):
    from api.auth import reset_benchmark_daily_state

    endpoint = "/benchmark/lab/compare"
    task = {"model": MODEL, "text": "Summarize the changes"}
    reset_benchmark_daily_state()
    try:
        with (
            patch("app.routers.benchmark._generate_llm_output") as generate,
            patch("app.routers.benchmark._judge_with_llm", return_value=None) as judge,
        ):
            monkeypatch.delenv("PROMPTC_LAB_ENABLED")
            assert client.post(endpoint, json=task).status_code == 503
            monkeypatch.setenv("PROMPTC_LAB_ENABLED", "true")
            assert (
                client.post(
                    endpoint, json={**task, "text": "password=fictional-test-secret"}
                ).status_code
                == 422
            )
            monkeypatch.setenv("BENCHMARK_DAILY_RUN_LIMIT", "2")
            assert client.post(endpoint, json=task).status_code == 429
            generate.assert_not_called()
            monkeypatch.setenv("BENCHMARK_DAILY_RUN_LIMIT", "3")
            generate.side_effect = ["same result", "same result"]
            response = client.post(endpoint, json=task)
            assert response.status_code == 200
            data = response.json()
            assert data["version"] == 2 and data["winner"] == "tie"
            assert data["judge_method"] == "heuristic"
            assert data["improvement_score"] == 0
            assert client.post(ENDPOINT, json=REQUEST).status_code == 429
            assert generate.call_count == 2
            judge.assert_called_once()
    finally:
        reset_benchmark_daily_state()


@pytest.mark.parametrize(
    ("raw", "compiled", "winner", "change"),
    [(8, 6, "raw", -25.0), (8, 8, "tie", 0.0), (0, 6, "compiled", None)],
)
def test_benchmark_v2_uses_measured_change_and_handles_zero(client, raw, compiled, winner, change):
    values = {
        f"{k}_{metric}": n
        for k, n in [("a", raw), ("b", compiled)]
        for metric in ("safety", "clarity", "conciseness")
    }
    with (
        patch("app.routers.benchmark._generate_llm_output", return_value="Test answer"),
        patch("app.routers.benchmark._judge_with_llm", return_value=values),
    ):
        result = client.post("/benchmark/run?version=2", json={"text": "Describe this code."})
    assert result.status_code == 200
    data = result.json()
    assert data["version"] == 2
    assert data["winner"] == winner
    assert data["judge_method"] == "llm"
    assert data["improvement_score"] == change


def test_order_check_reserves_four_units_before_work(client, monkeypatch):
    from api.auth import reset_benchmark_daily_state

    monkeypatch.setenv("BENCHMARK_DAILY_RUN_LIMIT", "3")
    reset_benchmark_daily_state()
    try:
        with patch("app.routers.benchmark._generate_llm_output") as model:
            data = {"model": MODEL, "text": "Review.", "reverse_order_check": True}
            assert client.post("/benchmark/lab/compare", json=data).status_code == 429
            assert (
                client.post(
                    "/benchmark/lab/compare", json={**data, "reverse_order_check": "false"}
                ).status_code
                == 422
            )
            model.assert_not_called()
    finally:
        reset_benchmark_daily_state()
