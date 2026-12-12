"""Single-user profile persistence. This module is opened only by promptc studio."""

from __future__ import annotations

from datetime import datetime
import json
import math
import os
from pathlib import Path
import secrets
import tempfile
import threading
import time
from uuid import uuid4

from filelock import FileLock

from . import plan_auth as auth
from .connections import PLAN, Route
from .inference import ModelError, list_models


def _credentials(data: dict, old: dict | None = None) -> dict:
    if (
        data.get("token_type", "").lower() != "bearer"
        or not isinstance(data.get("access_token"), str)
        or not data["access_token"]
        or type(data.get("expires_in")) is not int
        or data["expires_in"] <= 0
    ):
        raise ValueError("Incomplete token response")
    scopes = data["scope"].split() if "scope" in data else (old or {}).get("scopes", [])
    if old and not data.get("refresh_token"):
        raise ValueError("Missing rotated token")
    expires = time.time() + data["expires_in"]
    earliest = data.get("earliest_refresh_at") or 0
    if isinstance(earliest, str) and not earliest.isdecimal():
        stamp = datetime.fromisoformat(earliest.replace("Z", "+00:00"))
        if stamp.tzinfo is None:
            raise ValueError("Expected a refresh time with a timezone")
        earliest = stamp.timestamp()
    earliest = float(earliest)
    if not math.isfinite(earliest) or earliest < 0:
        raise ValueError("Invalid refresh time")
    return {
        "access": data["access_token"],
        "refresh": data.get("refresh_token") or "",
        "id": old["id"] if old else data["id_token"],
        "scopes": scopes,
        "expires": expires,
        "earliest": earliest,
    }


def _sharing(profile: dict) -> bool:
    token = profile.get("token", {})
    return bool(token.get("access") and auth.SCOPE in token.get("scopes", []))


class PlanStore:
    def __init__(self, folder: Path):
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        if folder.is_symlink() or (os.name == "posix" and folder.stat().st_uid != os.getuid()):
            raise ValueError("Use a private settings directory.")
        if os.name == "posix":
            folder.chmod(0o700)
        self._path = folder / "chatgpt.json"
        self._lock = threading.RLock()
        self._lease = FileLock(str(folder / "studio.lock"), thread_local=False)
        self._lease.acquire(timeout=0)
        self._pending: auth.Attempt | None = None
        self._models: list[Route] = []
        self._paused: set[str] = set()
        self._closed = False
        try:
            if self._path.is_symlink():
                raise ValueError("Expected a regular profile file.")
            if self._path.exists():
                if os.name == "posix":
                    self._path.chmod(0o600)
                self._state = json.loads(self._path.read_text(encoding="utf-8"))
            else:
                self._state = {"host": uuid4().urn, "active": "", "profiles": {}}
                self._write()
        except Exception:
            self._lease.release()
            raise

    def _write(self) -> None:
        # tempfile creates owner-only files. os.replace preserves that mode.
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=self._path.parent, delete=False
        ) as f:
            try:
                json.dump(self._state, f)
                f.flush()
                os.fsync(f.fileno())
            except Exception:
                f.close()
                Path(f.name).unlink(missing_ok=True)
                raise
        try:
            os.replace(f.name, self._path)
        finally:
            Path(f.name).unlink(missing_ok=True)

    def close(self):
        with self._lock:
            self._closed = True
            self._pending = None
            self._models.clear()
            self._state.clear()
            self._lease.release()

    def _profile(self, profile: str) -> dict:
        if self._closed or profile not in self._state["profiles"]:
            raise ModelError("Select a saved ChatGPT connection.")
        return self._state["profiles"][profile]

    def public(self) -> dict:
        with self._lock:
            return {
                "active": self._state["active"],
                "profiles": [
                    {
                        "id": key,
                        "label": p["label"],
                        "email": p.get("email", ""),
                        "signedIn": "token" in p,
                        "sharing": _sharing(p),
                        "paused": key in self._paused,
                    }
                    for key, p in self._state["profiles"].items()
                ],
            }

    def attempt(self, callback: str, profile: str, consent: bool) -> auth.Attempt:
        with self._lock:
            saved = self._profile(profile) if profile else {}
            self._pending = auth.Attempt(
                host=self._state["host"],
                redirect=callback,
                profile=profile,
                client=saved.get("client", auth.DYNAMIC),
                hint=saved.get("token", {}).get("id", ""),
                consent=consent and bool(profile),
            )
            return self._pending

    def pending(self, attempt: auth.Attempt) -> bool:
        with self._lock:
            return self._pending is attempt

    def cancel(self, attempt: auth.Attempt):
        with self._lock:
            if self._pending is attempt:
                self._pending = None

    def finish(self, attempt: auth.Attempt, issued: str, code: str) -> str:
        with self._lock:
            if self._pending is not attempt:
                raise ValueError("Sign-in expired")
            self._pending = None
            profiles = self._state["profiles"]
            key = attempt.profile
            if not key:
                if any(p["client"] == issued for p in profiles.values()):
                    raise ValueError("Use the existing registration")
                key = secrets.token_hex(5)
                profiles[key] = {"client": issued, "label": f"Connection {len(profiles) + 1}"}
                # Save the issued client before redeeming the one-time code.
                self._write()
            profile = self._profile(key)
            if issued != profile["client"]:
                raise ValueError("Client ID changed")
            data = auth.exchange(
                issued,
                grant_type="authorization_code",
                code=code,
                code_verifier=attempt.verifier,
                redirect_uri=attempt.redirect,
            )
            claims = auth.verify_identity(data["id_token"], issued, attempt.nonce)
            if profile.get("subject", claims["sub"]) != claims["sub"]:
                raise ValueError("Account changed")
            token = _credentials(data)
            first = auth.SCOPE in token["scopes"] and not self._state.get("welcomed")
            profile.update(token=token, subject=claims["sub"], email=claims.get("email") or "")
            self._activate(key)
            if not _sharing(profile):
                return "permission"
            if first:
                self._state["welcomed"] = True
                self._write()
        try:
            self.discover(key)
        except Exception:
            return "welcome" if first else "catalog"
        return "welcome" if first else "connected"

    def _activate(self, key: str):
        self._pending = None
        self._state["active"] = key
        self._models.clear()
        self._paused.discard(key)
        self._write()

    def select(self, key: str):
        with self._lock:
            if "token" not in self._profile(key):
                raise ModelError("Sign in to this ChatGPT account first.")
            self._activate(key)
            if _sharing(self._profile(key)):
                self.discover(key)

    def sign_out(self, key: str) -> bool:
        with self._lock:
            profile = self._profile(key)
            self._pending = None
            refresh = profile.get("token", {}).get("refresh")
            try:
                return not refresh or auth.revoke(profile["client"], refresh)
            finally:
                self._clear(key)

    def _clear(self, key: str):
        self._profile(key).pop("token", None)
        if self._state["active"] == key:
            self._state["active"] = ""
            self._models.clear()
        self._paused.discard(key)
        self._write()

    def access_token(self, key: str) -> str:
        with self._lock:
            profile = self._profile(key)
            if key != self._state["active"] or not _sharing(profile):
                raise ModelError("Enable ChatGPT plan usage in AI connections.")
            if key in self._paused:
                raise ModelError("Check Manage usage, then refresh your ChatGPT models.")
            token = profile["token"]
            now = time.time()
            if token["expires"] > now + 60:
                return token["access"]
            if not token["refresh"] or now < token["earliest"]:
                if now < token["expires"]:
                    return token["access"]
                raise ModelError("Sign in to ChatGPT again.")
            try:
                data = auth.exchange(
                    profile["client"], grant_type="refresh_token", refresh_token=token["refresh"]
                )
                profile["token"] = _credentials(data, token)
            except auth.GrantError:
                self._clear(key)
                raise ModelError("Sign in to ChatGPT again.") from None
            if not _sharing(profile):
                self._models.clear()
            self._write()
            if not _sharing(profile):
                raise ModelError("Enable ChatGPT plan usage in AI connections.")
            return profile["token"]["access"]

    def failed(self, key: str, code: str | None):
        with self._lock:
            if self._closed or self._state["active"] != key:
                return
            if code == "subscription_sharing_usage_limit_exceeded":
                self._paused.add(key)
                self._models.clear()
                raise ModelError("Usage limit reached. Open Manage usage in AI connections.")
            if code == "subscription_sharing_user_not_eligible":
                self._models.clear()
                raise ModelError("Your account or workspace does not allow ChatGPT plan usage.")
            if code in {
                "chatpass_v2_scope_not_authorized",
                "chatpass_v2_invalid_authorization_context",
            }:
                self._models.clear()
                raise ModelError("Check ChatGPT plan permissions in AI connections.")
            if code in {
                "subscription_sharing_usage_unavailable",
                "subscription_sharing_user_unavailable",
            }:
                raise ModelError("ChatGPT plan access is temporarily unavailable. Try again later.")
            if code == "subscription_sharing_unsupported_capability":
                raise ModelError("This request is unavailable with the selected ChatGPT model.")

    def discover(self, key: str) -> None:
        with self._lock:
            if key != self._state["active"] or not _sharing(self._profile(key)):
                raise ModelError("Select a ChatGPT account with plan access.")
            self._paused.discard(key)
            items = list_models(Route(PLAN, "", profile=key))
            self._models = [
                Route(PLAN, item["id"], source="plan", display=item["label"], profile=key)
                for item in items
            ]

    def routes(self) -> list[Route]:
        with self._lock:
            return list(self._models)
