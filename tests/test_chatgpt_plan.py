"""Full local OAuth round-trip and plan streaming against synthetic OpenAI responses."""

import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
import hashlib
from http.client import HTTPConnection
import json
import os
import time
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from cryptography.hazmat.primitives.asymmetric import rsa
from filelock import Timeout
import httpx
import jwt
import pytest

from app.llm import plan_auth as auth
from app.llm.connections import connections
from app.llm.inference import ModelError, generate_text
from app.llm.plan_store import PlanStore

ISSUED = "oaiapp_test"
CALLBACK = "http://127.0.0.1:12345/auth/callback"
CLIENT = "http://127.0.0.1:3000/connections"
CREDENTIAL = {
    "token_type": "Bearer",
    "access_token": "fixture-access",
    "refresh_token": "fixture-refresh",
    "expires_in": 3600,
    "id_token": "fixture-id",
    "scope": auth.SCOPES,
}
MODELS = [{"id": "example-model", "label": "Plan model"}]
IDENTITY = {"sub": "identity-1", "email": "demo@example.com"}


@pytest.fixture
def store(tmp_path, monkeypatch):
    store = PlanStore(tmp_path / "private")
    monkeypatch.setattr(connections, "plan", store)
    monkeypatch.setenv("PROMPTC_LAB_ENABLED", "false")
    yield store
    store.close()


def _login(store, issued=ISSUED, profile="", identity=IDENTITY, **token):
    attempt = store.attempt(CALLBACK, profile, False)
    with (
        patch("app.llm.plan_auth.exchange", return_value={**CREDENTIAL, **token}),
        patch("app.llm.plan_auth.verify_identity", return_value=identity),
        patch("app.llm.plan_store.list_models", return_value=MODELS),
    ):
        return store.finish(attempt, issued, "code")


def test_client_registration_pkce_and_replay(store):
    a = store.attempt(CALLBACK, "", False)
    b = store.attempt(CALLBACK, "", False)
    assert not store.pending(a) and store.pending(b)
    assert a.state != b.state and a.nonce != b.nonce and a.verifier != b.verifier
    query = parse_qs(urlsplit(b.url()).query)
    assert query["ext_agent_host_id"] == [a.host] and a.host.startswith("urn:uuid:")
    assert query["client_id"] == [auth.DYNAMIC] and query["agent_name_hint"] == ["Prompt Compiler"]
    assert query["resource"] == ["https://api.openai.com/v1"]
    assert auth.SCOPE in query["scope"][0]
    assert query["code_challenge_method"] == ["S256"]
    assert query["code_challenge"] == [
        base64.urlsafe_b64encode(hashlib.sha256(b.verifier.encode()).digest()).decode().rstrip("=")
    ]
    with pytest.raises(ValueError):
        store.finish(a, ISSUED, "x")
    state = f"state={b.state}"
    for bad in (
        "state=wrong&code=x",
        state + "&code=x",
        state + "&code=x&client_id=dynamic_agent_client",
        state + "&code=x&client_id=oaiapp_test&code=y",
    ):
        with pytest.raises(ValueError):
            b.validate(bad)
    with pytest.raises(PermissionError):
        b.validate(state + "&error=access_denied")
    assert b.validate(state + "&code=x&client_id=oaiapp_test") == (ISSUED, "x")


@pytest.fixture(scope="module")
def signing_pair():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
    return key, {**jwk, "kid": "fixture", "alg": "RS256"}


@pytest.mark.parametrize(
    "override",
    [
        {},
        {"nonce": "bad"},
        {"aud": "other"},
        {"iss": "https://example.com"},
        {"exp": 12},
        {"azp": "other"},
        {"sub": ""},
    ],
)
def test_verify_signature_and_claims(override, signing_pair):
    key, jwk = signing_pair
    data = dict(IDENTITY, iss=auth.ISSUER, aud=ISSUED, exp=int(time.time()) + 120, nonce="nonce")
    data.update(override)
    token = jwt.encode(data, key, algorithm="RS256", headers={"kid": "fixture"})
    with patch(
        "app.llm.plan_auth.httpx.get",
        return_value=httpx.Response(
            200, request=httpx.Request("GET", auth.ISSUER), json={"keys": [jwk]}
        ),
    ):
        if override:
            with pytest.raises((ValueError, jwt.InvalidTokenError)):
                auth.verify_identity(token, ISSUED, "nonce")
        else:
            assert auth.verify_identity(token, ISSUED, "nonce")["sub"] == "identity-1"


def _local_get(url):
    address = urlsplit(url)
    assert address.hostname == "127.0.0.1"
    client = HTTPConnection(address.hostname, address.port, timeout=4)
    try:
        client.request("GET", address.path + ("?" + address.query if address.query else ""))
        response = client.getresponse()
        return response.status, response.getheader("location")
    finally:
        client.close()


def test_real_loopback_callback_no_browser_tokens(store, capsys):
    start = auth.begin_login(store, CLIENT, "", False)
    status, url = _local_get(start)
    assert status == 303 and url.startswith(auth.ISSUER)
    params = parse_qs(urlsplit(url).query)
    base = params["redirect_uri"][0]
    assert _local_get(base + "?state=bad&code=bad")[0] == 400
    with (
        patch("app.llm.plan_auth.exchange", return_value=CREDENTIAL) as exchange,
        patch("app.llm.plan_auth.verify_identity", return_value=IDENTITY),
        patch("app.llm.plan_store.list_models", return_value=MODELS),
    ):
        status, after = _local_get(
            base + "?state=" + params["state"][0] + "&client_id=" + ISSUED + "&code=private-code"
        )
    assert status == 303 and after == CLIENT + "?login=welcome"
    assert (
        exchange.call_args.args == (ISSUED,) and exchange.call_args.kwargs["redirect_uri"] == base
    )
    assert "private-code" not in str(capsys.readouterr())
    assert "fixture" not in json.dumps(store.public())
    assert [r.model for r in store.routes()] == ["example-model"]


def test_no_permission_no_inference_and_reauthorization(store):
    assert _login(store, scope="openid profile email") == "permission"
    key = store.public()["active"]
    assert not store.routes()
    with pytest.raises(ModelError):
        store.access_token(key)
    a = store.attempt(CALLBACK, key, True)
    url = parse_qs(urlsplit(a.url()).query)
    assert url["client_id"] == [ISSUED] and "agent_name_hint" not in url
    assert url["prompt"] == ["consent"] and url["id_token_hint"] == ["fixture-id"]
    assert a.validate("state=" + a.state + "&code=valid") == (ISSUED, "valid")
    with pytest.raises(ValueError):
        a.validate("state=" + a.state + "&code=valid&client_id=wrong")
    assert _login(store, profile=key) == "welcome"
    assert _login(store, profile=key) == "connected"


def test_profiles_switching_and_sign_out(store, tmp_path):
    _login(store)
    first = store.public()["active"]
    route = store.routes()[0]
    _login(store, "oaiapp_2", access_token="another")
    second = store.public()["active"]
    assert second != first and len(store.public()["profiles"]) == 2
    with pytest.raises(ValueError):
        connections.resolve(route.id)
    with pytest.raises(ModelError):
        store.access_token(first)
    with pytest.raises(ValueError):
        _login(store, profile=first, identity={"sub": "identity-2"})
    assert store.access_token(second) == "another"
    with patch("app.llm.plan_store.list_models", return_value=MODELS):
        store.select(first)
    assert store.access_token(first) == "fixture-access"
    with patch("app.llm.plan_auth.revoke", return_value=False) as revoke:
        assert not store.sign_out(first)
        revoke.assert_called_once_with(ISSUED, "fixture-refresh")
    assert not store.routes()
    assert "id_token_hint" not in store.attempt(CALLBACK, first, False).url()
    saved = tmp_path / "private" / "chatgpt.json"
    assert "token" not in json.loads(saved.read_text())["profiles"][first]
    if os.name == "posix":
        assert saved.stat().st_mode & 0o777 == 0o600
    with pytest.raises(Timeout):
        PlanStore(saved.parent)


def test_registration_survives_exchange_failure_and_restart(tmp_path):
    store = PlanStore(tmp_path)
    attempt = store.attempt(CALLBACK, "", False)
    with (
        patch("app.llm.plan_auth.exchange", side_effect=auth.GrantError),
        pytest.raises(auth.GrantError),
    ):
        store.finish(attempt, ISSUED, "expired")
    assert not store.public()["active"]
    key = store.public()["profiles"][0]["id"]
    store.close()
    again = PlanStore(tmp_path)
    after = again.attempt(CALLBACK, key, False)
    assert after.client == ISSUED and after.host == attempt.host
    again.close()


def test_serialized_refresh_and_revocation(store):
    _login(store, expires_in=1)
    key = store.public()["active"]
    rotated = {**CREDENTIAL, "access_token": "new-access", "refresh_token": "new-refresh"}
    with (
        patch("app.llm.plan_auth.exchange", return_value=rotated) as exchange,
        ThreadPoolExecutor(4) as pool,
    ):
        assert list(pool.map(store.access_token, [key] * 4)) == ["new-access"] * 4
    exchange.assert_called_once_with(
        ISSUED, grant_type="refresh_token", refresh_token="fixture-refresh"
    )
    with patch("app.llm.plan_auth.revoke", return_value=True) as revoke:
        assert store.sign_out(key)
    revoke.assert_called_once_with(ISSUED, "new-refresh")


def test_terminal_refresh_error_clears_tokens_temporary_failure_does_not(store):
    _login(store, expires_in=2)
    key = store.public()["active"]
    with (
        patch("app.llm.plan_auth.exchange", side_effect=httpx.ReadTimeout("temporary")),
        pytest.raises(httpx.ReadTimeout),
    ):
        store.access_token(key)
    assert store.public()["profiles"][0]["signedIn"]
    with (
        patch("app.llm.plan_auth.exchange", side_effect=auth.GrantError),
        pytest.raises(ModelError),
    ):
        store.access_token(key)
    assert not store.public()["profiles"][0]["signedIn"] and not store.routes()


@pytest.mark.parametrize("complete", [True, False])
def test_responses_api_stream_only_accepts_completion(store, complete):
    _login(store)
    route = store.routes()[0]
    events = [{"type": "response.output_text.delta", "delta": "done"}]
    if complete:
        events.append({"type": "response.completed", "response": {"usage": {"output_tokens": 9}}})
    data = "\n\n".join("data: " + json.dumps(e) for e in events) + "\n\ndata: [DONE]\n\n"
    usage = {}
    with patch(
        "app.llm.inference.httpx.stream", return_value=nullcontext(httpx.Response(200, text=data))
    ) as stream:
        messages = [
            {"role": "system", "content": "Instructions"},
            {"role": "user", "content": "Question"},
        ]

        def call():
            return generate_text(
                route, messages, json_mode=False, max_tokens=50, timeout=3, usage=usage
            )

        if complete:
            assert call() == "done" and usage == {"completion_tokens": 9}
        else:
            with pytest.raises(ModelError, match="completion"):
                call()
        assert stream.call_args.args == ("POST", "https://api.openai.com/v1/responses")
        assert stream.call_args.kwargs["json"] == {
            "model": "example-model",
            "instructions": "Instructions",
            "input": messages[1:],
            "store": False,
            "stream": True,
        }
        assert stream.call_args.kwargs["headers"]["Authorization"] == "Bearer fixture-access"


def test_catalog_visibility_and_pause_on_usage_limit(store):
    result = {
        "models": [
            {"visibility": "hidden", "slug": "secret"},
            {"visibility": "list", "slug": "visible", "display_name": "For you"},
        ]
    }
    _login(store)
    key = store.public()["active"]
    with patch("app.llm.inference.httpx.get", return_value=httpx.Response(200, json=result)):
        store.discover(key)
    assert [r.display for r in store.routes()] == ["For you"]
    with pytest.raises(ModelError, match="Manage usage"):
        store.failed(key, "subscription_sharing_usage_limit_exceeded")
    assert not store.routes()
    with pytest.raises(ModelError):
        store.access_token(key)


@pytest.mark.parametrize(
    "code,available",
    [
        ("subscription_sharing_user_not_eligible", False),
        ("chatpass_v2_scope_not_authorized", False),
        ("chatpass_v2_invalid_authorization_context", False),
        ("subscription_sharing_usage_unavailable", True),
        ("subscription_sharing_user_unavailable", True),
        ("subscription_sharing_unsupported_capability", True),
    ],
)
def test_plan_errors_preserve_valid_credentials(store, code, available):
    _login(store)
    with pytest.raises(ModelError):
        store.failed(store.public()["active"], code)
    assert store.public()["profiles"][0]["signedIn"]
    assert bool(store.routes()) == available


def test_refresh_window_and_server_failure(store):
    _login(store, expires_in=40, earliest_refresh_at="2090-01-01T00:00:00Z")
    with patch("app.llm.plan_auth.exchange") as exchange:
        assert store.access_token(store.public()["active"]) == "fixture-access"
        exchange.assert_not_called()
    with (
        patch(
            "app.llm.plan_auth.httpx.post",
            return_value=httpx.Response(503, json={"error": "invalid_grant"}),
        ),
        pytest.raises(ValueError),
    ):
        auth.exchange(ISSUED, grant_type="refresh_token", refresh_token="fixture")
