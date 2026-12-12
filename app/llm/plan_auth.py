"""OpenAI Sign in with ChatGPT for the local, single-user studio.

https://developers.openai.com/siwc/token-sharing-open-source/sign-in
No shared OAuth secret, Codex session or private ChatGPT endpoint is used.
"""

from __future__ import annotations

import base64
import hashlib
import re
import secrets
import threading
import time
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx
import jwt

ISSUER = "https://auth.openai.com"
TOKEN = ISSUER + "/api/accounts/oauth/token"
RESOURCE = "https://api.openai.com/v1"
DYNAMIC = "dynamic_agent_client"
SCOPE = "chatgpt.tokens.use.direct"
SCOPES = "openid profile email offline_access resource.invoke " + SCOPE
CALLBACK = "/auth/callback"
CLIENT_ID = re.compile(r"[A-Za-z0-9._-]{1,256}")


def verify_identity(token: str, client: str, nonce: str) -> dict:
    """Use only OpenAI's published key set and the algorithm from discovery."""
    kid = jwt.get_unverified_header(token).get("kid")
    if not isinstance(kid, str) or not kid:
        raise ValueError("Missing signing key ID")
    response = httpx.get(ISSUER + "/.well-known/jwks.json", timeout=10)
    response.raise_for_status()
    key = jwt.PyJWKSet.from_dict(response.json())[kid]
    claims = jwt.decode(
        token,
        key.key,
        algorithms=["RS256"],
        audience=client,
        issuer=ISSUER,
        options={"require": ["exp", "iss", "aud", "sub", "nonce"]},
    )
    if (
        not claims["sub"]
        or not secrets.compare_digest(nonce, claims["nonce"])
        or claims.get("azp", client) != client
        or (isinstance(claims["aud"], list) and len(claims["aud"]) > 1 and not claims.get("azp"))
    ):
        raise ValueError("Could not verify ChatGPT identity")
    return claims


class GrantError(Exception):
    pass


def exchange(client: str, **grant: str) -> dict:
    response = httpx.post(
        TOKEN,
        data={"client_id": client, "resource": RESOURCE, **grant},
        timeout=15,
        follow_redirects=False,
    )
    data = response.json()
    if response.status_code != 200:
        error = data.get("error")
        if isinstance(error, dict):
            error = error.get("code")
        if 400 <= response.status_code < 500 and error in {
            "invalid_grant",
            "invalid_refresh_token",
            "token_expired",
            "refresh_token_expired",
            "refresh_token_invalidated",
            "refresh_token_reused",
        }:
            raise GrantError("Sign in to ChatGPT again.")
        raise ValueError("ChatGPT could not complete authorization.")
    return data


def revoke(client: str, token: str) -> bool:
    for attempt in range(2):
        try:
            config = httpx.get(ISSUER + "/.well-known/openid-configuration", timeout=5)
            config.raise_for_status()
            discovery = config.json()
            url = discovery["revocation_endpoint"]
            if discovery["issuer"] != ISSUER or not url.startswith(ISSUER + "/"):
                return False
            response = httpx.post(
                url,
                data={"client_id": client, "token": token, "token_type_hint": "refresh_token"},
                timeout=6,
                follow_redirects=False,
            )
            if response.status_code < 500:
                return response.status_code == 200
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            pass
        if not attempt:
            time.sleep(0.4)
    return False


@dataclass(repr=False)
class Attempt:
    host: str
    redirect: str
    profile: str = ""
    client: str = DYNAMIC
    hint: str = ""
    consent: bool = False
    state: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    nonce: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    verifier: str = field(default_factory=lambda: secrets.token_urlsafe(64))

    def url(self) -> str:
        challenge = base64.urlsafe_b64encode(hashlib.sha256(self.verifier.encode()).digest())
        params = {
            "response_type": "code",
            "client_id": self.client,
            "redirect_uri": self.redirect,
            "ext_agent_host_id": self.host,
            "state": self.state,
            "nonce": self.nonce,
            "code_challenge_method": "S256",
            "code_challenge": challenge.decode().rstrip("="),
            "resource": RESOURCE,
            "scope": SCOPES,
        }
        if self.client == DYNAMIC:
            params["agent_name_hint"] = "Prompt Compiler"
        elif self.hint:
            params["id_token_hint"] = self.hint
        if self.consent:
            params["prompt"] = "consent"
        return ISSUER + "/api/accounts/authorize?" + urlencode(params)

    def validate(self, query: str) -> tuple[str, str]:
        values = parse_qs(query, keep_blank_values=True, max_num_fields=32)
        if any(len(v) != 1 for v in values.values()):
            raise ValueError("Ambiguous callback")
        state = values.get("state", [""])[0]
        if not state.isascii() or not secrets.compare_digest(state, self.state):
            raise ValueError("Unrecognized callback")
        if "error" in values:
            raise PermissionError("Authorization cancelled")
        issued = values.get("client_id", [self.client])[0]
        code = values.get("code", [""])[0]
        if (
            not code
            or len(code) > 8192
            or not CLIENT_ID.fullmatch(issued)
            or issued == DYNAMIC
            or (self.client != DYNAMIC and self.client != issued)
        ):
            raise ValueError("Invalid authorization response")
        return issued, code


class _Callback(HTTPServer):
    def handle_error(self, request, client_address):
        # Never send callback URLs or error tracebacks to access logs.
        pass

    def get_request(self):
        sock, address = super().get_request()
        sock.settimeout(3)
        return sock, address


def begin_login(store, return_url: str, profile: str, consent: bool) -> str:
    """Launch a one-use listener. No ID token or callback code enters the web app."""
    start_path = "/continue/" + secrets.token_urlsafe(32)
    finished = threading.Event()
    started = False

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def redirect_to(self, destination: str):
            self.send_response(303)
            self.send_header("Location", destination)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            nonlocal started
            if self.headers.get("Host") != address or finished.is_set():
                self.send_error(400)
                return
            if self.path == start_path and not started:
                started = True
                self.redirect_to(attempt.url())
                return
            target = urlsplit(self.path)
            if target.path != CALLBACK or not started:
                self.send_error(404)
                return
            try:
                issued, code = attempt.validate(target.query)
            except PermissionError:
                result = "cancelled"
            except ValueError:
                self.send_error(400, "Invalid callback")
                return
            else:
                try:
                    result = store.finish(attempt, issued, code)
                except Exception:
                    result = "failed"
            finished.set()
            self.redirect_to(return_url + "?login=" + result)

    server = _Callback(("127.0.0.1", 0), Handler)
    address = "127.0.0.1:" + str(server.server_port)
    try:
        attempt = store.attempt("http://" + address + CALLBACK, profile, consent)
    except Exception:
        server.server_close()
        raise

    def serve():
        with server:
            deadline = time.monotonic() + 300
            server.timeout = 0.5
            while not finished.is_set() and time.monotonic() < deadline and store.pending(attempt):
                server.handle_request()
            store.cancel(attempt)

    threading.Thread(target=serve, name="chatgpt-sign-in", daemon=True).start()
    return "http://" + address + start_path
