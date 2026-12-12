"""Local session, hosted allowlist and provider contracts. Never use a real key."""

import json
from unittest.mock import MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from api.main import app
from app.llm.connections import PROVIDERS, Route, connections, server_routes
from app.llm.inference import ModelError, generate_text
from app.llm.plan_store import PlanStore
from app.llm_engine.client import WorkerClient

CATALOG = "/connections/catalog"
MANAGE = "/connections/manage"
GENERATE = "/benchmark/lab/generate"
MESSAGES = [{"role": "system", "content": "Guide"}, {"role": "user", "content": "Task"}]
TRIAL = {"purpose": "trial", "model": "openai::test-model", "prompt": "Explain the meeting."}


@pytest.fixture(autouse=True)
def isolate(monkeypatch):
    monkeypatch.setenv("PROMPTC_LAB_ENABLED", "true")
    monkeypatch.setenv("PROMPTC_PROVIDERS", "openai")
    monkeypatch.setenv("OPENAI_API_KEY", "fixture-credential")
    monkeypatch.setenv("OPENAI_MODELS", "test-model, second, test-model")
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.setattr(connections, "_sessions", {})
    monkeypatch.setattr(connections, "plan", None)


@pytest.fixture
def private(tmp_path, monkeypatch):
    store = PlanStore(tmp_path / "account")
    monkeypatch.setattr(connections, "plan", store)
    monkeypatch.setattr(app.state, "studio_origin", "http://127.0.0.1:3000", raising=False)
    monkeypatch.setattr(app.state, "studio_secret", "local-bridge", raising=False)
    with TestClient(app, client=("127.0.0.1", 9988)) as client:
        assert client.get(CATALOG).status_code == 403
        client.headers["x-promptc-studio"] = "local-bridge"
        yield client
    store.close()


def test_hosted_catalog_has_no_local_accounts_or_secret_inputs():
    client = TestClient(app)
    result = client.get(CATALOG)
    assert result.status_code == 200
    assert result.json()["plan"] is None and not result.json()["personal"]
    assert "fixture-credential" not in result.text and "api.openai.com" not in result.text
    assert [m["id"] for m in result.json()["models"]] == ["openai::test-model", "openai::second"]
    assert client.post(MANAGE, json={"action": "sign-in"}).status_code == 404
    assert client.post(MANAGE, json={"action": "connect", "key": "value"}).status_code == 404
    assert "fixture-credential" not in repr(server_routes())


def test_local_session_does_not_replace_server_key(private, monkeypatch):
    details = {"provider": "openai", "key": "local-credential", "models": "test-model"}
    assert private.post(MANAGE, json={"action": "connect", **details}).status_code == 200
    assert connections.resolve("openai::test-model").key == "fixture-credential"
    assert connections.resolve("openai.studio::test-model").key == "local-credential"
    data = private.get(CATALOG)
    assert "credential" not in data.text and data.json()["personal"]
    monkeypatch.setenv("PROMPTC_LAB_ENABLED", "false")
    assert list(connections.routes()) == ["openai.studio::test-model"]
    assert private.post(MANAGE, json={"action": "disconnect", "provider": "openai"}).is_success
    assert connections.routes() == {}
    with pytest.raises(ValueError):
        connections.resolve("openai.studio::test-model")


def test_discovery_is_fixed_destination_filters_and_makes_no_generation(private):
    with patch("app.llm.inference.httpx.get") as get, patch("app.llm.inference.httpx.post") as post:
        get.return_value = httpx.Response(
            200, json={"data": [{"id": "qwen3:1.5b"}, {"id": "bad id"}]}
        )
        data = private.post(
            MANAGE,
            json={
                "action": "discover",
                "provider": "ollama",
                "url": "https://invalid.example/",
                "key": "do-not-forward",
            },
        )
        assert data.json() == {"items": [{"id": "qwen3:1.5b", "label": "qwen3:1.5b"}]}
        assert get.call_args.args[0] == "http://127.0.0.1:11434/v1/models"
        assert not get.call_args.kwargs["headers"]
        post.assert_not_called()


@pytest.mark.parametrize(
    "values",
    [
        {"provider": "custom"},
        {"key": "secret with whitespace"},
        {"models": "sk-not-a-model"},
        {"provider": "bad"},
        {"key": {}},
        {"models": "https://bad.example?q=1"},
        {"models": "../x"},
    ],
)
def test_invalid_settings_never_echo_keys(private, values):
    data = {
        "action": "connect",
        "provider": "openai",
        "key": "secret-local",
        "models": "test-model",
    }
    result = private.post(MANAGE, json={**data, **values})
    assert result.status_code in (400, 422)
    assert "secret" not in result.text and "sk-not-a-model" not in result.text


def test_fail_closed_for_unknown_or_unsafe_custom_bases(monkeypatch):
    monkeypatch.setenv("PROMPTC_PROVIDERS", "custom")
    monkeypatch.setenv("CUSTOM_API_KEY", "custom-key")
    monkeypatch.setenv("CUSTOM_MODELS", "text-1")
    for invalid in (
        "",
        "http://example.com",
        "https://a:b@example.com",
        "https://example.com/?to=x",
    ):
        monkeypatch.setenv("CUSTOM_BASE_URL", invalid)
        assert not server_routes()
    monkeypatch.setenv("CUSTOM_BASE_URL", "https://gateway.example.com/api/v1/")
    assert server_routes()[0].provider.url == "https://gateway.example.com/api/v1"


@pytest.mark.parametrize("provider", PROVIDERS.values(), ids=PROVIDERS.keys())
def test_transport_contracts(provider):
    route = Route(
        provider.scoped("my-resource"), "test-model", "" if provider.local else "selected-key"
    )
    if provider.id == "custom":
        from dataclasses import replace

        route = replace(route, provider=replace(provider, url="https://gateway.example.com/v1"))
    if provider.protocol == "responses":
        body = {
            "status": "completed",
            "output": [
                {"type": "message", "content": [{"type": "output_text", "text": "reply"}]},
            ],
        }
    elif provider.protocol == "messages":
        body = {"stop_reason": "end_turn", "content": [{"type": "text", "text": "reply"}]}
    else:
        body = {"choices": [{"finish_reason": "stop", "message": {"content": "reply"}}]}
    body["usage"] = {"input_tokens": 15, "output_tokens": 4, "private": "extra"}
    usage = {}
    with patch("app.llm.inference.httpx.post", return_value=httpx.Response(200, json=body)) as post:
        result = generate_text(
            route, MESSAGES, json_mode=False, max_tokens=234, timeout=5, usage=usage
        )
    assert result == "reply" and usage == {"prompt_tokens": 15, "completion_tokens": 4}
    assert post.call_count == 1
    url = post.call_args.args[0]
    options = post.call_args.kwargs
    assert options["follow_redirects"] is False
    request = options["json"]
    assert request["model"] == "test-model" and "selected-key" not in json.dumps(request)
    if provider.protocol == "messages":
        assert (
            "authorization" not in options["headers"]
            and options["headers"]["x-api-key"] == "selected-key"
        )
        assert url.endswith("/messages") and request["system"] == "Guide"
    elif provider.protocol == "responses":
        assert url.endswith("/responses") and request["store"] is False
        assert request["instructions"] == "Guide" and request["max_output_tokens"] == 234
    else:
        assert url == route.provider.url + "/chat/completions" and request["max_tokens"] == 234
        assert options["headers"] == (
            {} if provider.local else {"Authorization": "Bearer selected-key"}
        )


def test_explicit_compile_single_call_and_no_fallback_provider(monkeypatch):
    client = TestClient(app)
    worker = WorkerClient()
    response = {
        "status": "completed",
        "output": [
            {
                "type": "message",
                "content": [
                    {
                        "type": "output_text",
                        "text": json.dumps(
                            {"ir": {"goals": ["Write tests"]}, "plan": "Review inputs"}
                        ),
                    }
                ],
            }
        ],
    }
    with (
        patch("api.routes.compile._get_compiler") as factory,
        patch("api.routes.compile.CriticAgent") as critic,
        patch(
            "app.llm.inference.httpx.post", return_value=httpx.Response(200, json=response)
        ) as post,
        patch.object(worker.client.chat.completions, "create") as old,
    ):
        factory.return_value.worker = worker
        result = client.post(
            "/compile", json={"text": "Write tests for addition.", "model": TRIAL["model"]}
        )
        assert result.is_success and post.call_count == 1
        assert post.call_args.kwargs["json"]["model"] == "test-model"
        assert "test-model" not in worker.model
        critic.assert_not_called()
        old.assert_not_called()
        factory.return_value.compile.assert_not_called()
        assert (
            client.post(
                "/compile", json={"text": "Task", "v2": False, "model": TRIAL["model"]}
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/validate", json={"text": "Task", "offline_only": True, "model": TRIAL["model"]}
            ).status_code
            == 422
        )
        assert post.call_count == 1


def test_status_and_live_model_guards(monkeypatch):
    client = TestClient(app)
    worker = WorkerClient()
    assert not worker.is_configured
    with (
        patch("api.routes.lab._get_compiler", return_value=MagicMock(worker=worker)),
        patch("app.llm.inference.httpx.post") as post,
    ):
        post.return_value = httpx.Response(
            403, json={"error": {"message": "private upstream details"}}
        )
        assert client.get("/benchmark/lab/status").json()["enabled"]
        res = client.post(GENERATE, json=TRIAL)
        assert res.status_code == 502 and "private" not in res.text
        assert post.call_count == 1
        for model in ["openai::typo", "openai/gpt-oss-20b", "chatgpt::fake", "mock"]:
            assert client.post(GENERATE, json={**TRIAL, "model": model}).status_code == 422
        monkeypatch.setenv("PROMPTC_LAB_ENABLED", "false")
        assert not client.get("/benchmark/lab/status").json()["enabled"]
        assert client.post(GENERATE, json=TRIAL).status_code in {422, 503}
        assert post.call_count == 1


def test_no_partial_response_or_secret_in_error():
    with patch("app.llm.inference.httpx.post") as post:
        post.return_value = httpx.Response(200, json={"choices": [{"finish_reason": "length"}]})
        with pytest.raises(ModelError, match="complete"):
            generate_text(
                Route(PROVIDERS["groq"], "abc", "key"),
                MESSAGES,
                json_mode=False,
                max_tokens=15,
                timeout=2,
                usage={},
            )


@pytest.mark.parametrize(
    "name,slug,url",
    [
        ("azure", "deployment-name", "https://studio-5.openai.azure.com/openai/v1"),
        (
            "cloudflare",
            "@cf/my-model",
            "https://api.cloudflare.com/client/v4/accounts/studio-5/ai/v1",
        ),
        (
            "qwen",
            "qwen-text",
            "https://studio-5.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1",
        ),
    ],
)
def test_account_endpoints_are_fixed(private, monkeypatch, name, slug, url):
    monkeypatch.setenv("PROMPTC_PROVIDERS", name)
    monkeypatch.setenv(name.upper() + "_API_KEY", "server-credential")
    monkeypatch.setenv(name.upper() + "_MODELS", slug)
    data = {"action": "connect", "provider": name, "models": slug, "key": "local-credential"}
    for bad in ("", "bad.host", "bad/segment", "x?query", "-bad", "a@b", "a:8080", "x" * 64):
        monkeypatch.setenv(name.upper() + "_ACCOUNT", bad)
        assert not server_routes()
        assert private.post(MANAGE, json={**data, "account": bad}).status_code == 422
    monkeypatch.setenv(name.upper() + "_ACCOUNT", "studio-5")
    assert private.post(MANAGE, json={**data, "account": "studio-5"}).is_success
    assert [r.provider.url for r in connections.routes().values()] == [url, url]
    exposed = private.get(CATALOG).text
    assert "studio-5" not in exposed and "credential" not in exposed


def test_server_catalog_cannot_publish_a_key_as_a_model_id(monkeypatch):
    monkeypatch.setenv("OPENAI_MODELS", "fixture-credential")
    assert not server_routes()
    monkeypatch.setenv("OPENAI_MODELS", "test,org/fixture-credential")
    assert not server_routes()


@pytest.mark.parametrize("path", ["/compile", "/validate"])
def test_explicit_provider_failure_is_visible_and_never_logged_as_prompt(path, caplog):
    client = TestClient(app)
    worker = WorkerClient()
    with (
        patch("api.routes.compile._get_compiler", return_value=MagicMock(worker=worker)),
        patch("app.llm.inference.httpx.post") as post,
    ):
        post.return_value = httpx.Response(403, json={"error": {"message": "sensitive reply"}})
        result = client.post(
            path, json={"text": "Summarize this document.", "model": TRIAL["model"]}
        )
    assert result.status_code == 502 and "Access denied" in result.text
    assert "sensitive reply" not in caplog.text + result.text
    assert post.call_count == 1


@pytest.mark.parametrize("prefix", ["gsk_", "xai-", "hf_", "AIza", "pplx-"])
def test_secret_patterns_are_blocked_before_a_model_call(prefix):
    prompt = "Here is my credential " + prefix + "exampleTestValueOnly00000"
    with patch("app.llm.inference.httpx.post") as post:
        response = TestClient(app).post(GENERATE, json={**TRIAL, "prompt": prompt})
    assert response.status_code == 422 and prefix not in response.text
    post.assert_not_called()


def test_documented_connections_match_the_model_picker():
    from pathlib import Path

    guide = (Path(__file__).resolve().parents[1] / "docs/connections.md").read_text(
        encoding="utf-8"
    )
    for provider in PROVIDERS.values():
        assert f"| {provider.name} | `{provider.id}` |" in guide
        assert provider.url.replace("{account}", f"{provider.id.upper()}_ACCOUNT") in guide
