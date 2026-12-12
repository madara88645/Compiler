"""Explicit model routes. Credentials and URLs are never part of a model ID."""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass, field, replace
from functools import lru_cache
from pathlib import Path
from threading import RLock
from typing import Literal
from urllib.parse import urlsplit

from .openrouter_models import has_openrouter_key


@dataclass(frozen=True)
class Provider:
    id: str
    name: str
    url: str
    protocol: Literal["chat", "responses", "messages", "plan"] = "chat"
    local: bool = False
    account: str = ""

    def scoped(self, account: str) -> Provider:
        if not self.account:
            return self
        # Resource names occupy one DNS label or URL segment. Never accept a
        # host, path or full URL from the personal connection form.
        if not isinstance(account, str) or not re.fullmatch(
            r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?", account
        ):
            raise ValueError("Invalid provider resource")
        return replace(self, url=self.url.format(account=account))

    @property
    def key_env(self) -> str:
        return f"{self.id.upper()}_API_KEY"

    @property
    def models_env(self) -> str:
        return f"{self.id.upper()}_MODELS"


# Only the server operator can add a custom endpoint. In particular a remote
# request can never redirect a provider credential to a user-supplied base URL.
PROVIDERS = {
    p.id: p
    for p in (
        Provider("openrouter", "OpenRouter", "https://openrouter.ai/api/v1"),
        Provider("openai", "OpenAI", "https://api.openai.com/v1", "responses"),
        Provider("anthropic", "Anthropic", "https://api.anthropic.com/v1", "messages"),
        Provider(
            "gemini", "Google Gemini", "https://generativelanguage.googleapis.com/v1beta/openai"
        ),
        Provider("mistral", "Mistral AI", "https://api.mistral.ai/v1"),
        Provider("deepseek", "DeepSeek", "https://api.deepseek.com"),
        Provider("groq", "Groq", "https://api.groq.com/openai/v1"),
        Provider("xai", "xAI", "https://api.x.ai/v1"),
        Provider("together", "Together AI", "https://api.together.ai/v1"),
        Provider("fireworks", "Fireworks AI", "https://api.fireworks.ai/inference/v1"),
        Provider("cerebras", "Cerebras", "https://api.cerebras.ai/v1"),
        Provider("cohere", "Cohere", "https://api.cohere.ai/compatibility/v1"),
        Provider(
            "perplexity", "Perplexity Orchestrator", "https://api.perplexity.ai/orchestrator/v1"
        ),
        Provider("nvidia", "NVIDIA NIM", "https://integrate.api.nvidia.com/v1"),
        Provider("huggingface", "Hugging Face", "https://router.huggingface.co/v1"),
        Provider("sambanova", "SambaNova", "https://api.sambanova.ai/v1"),
        Provider("moonshot", "Moonshot AI", "https://api.moonshot.ai/v1"),
        Provider("deepinfra", "DeepInfra", "https://api.deepinfra.com/v1/openai"),
        Provider("minimax", "MiniMax", "https://api.minimax.io/v1"),
        Provider("zai", "Z.ai", "https://api.z.ai/api/paas/v4"),
        Provider("siliconflow", "SiliconFlow", "https://api.siliconflow.com/v1"),
        Provider("vercel", "Vercel AI Gateway", "https://ai-gateway.vercel.sh/v1"),
        Provider(
            "azure",
            "Azure OpenAI",
            "https://{account}.openai.azure.com/openai/v1",
            "responses",
            account="Azure resource name",
        ),
        Provider(
            "cloudflare",
            "Cloudflare Workers AI",
            "https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1",
            account="Cloudflare account ID",
        ),
        Provider(
            "qwen",
            "Qwen · Singapore",
            "https://{account}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1",
            account="Model Studio workspace ID",
        ),
        Provider("ollama", "Ollama", "http://127.0.0.1:11434/v1", local=True),
        Provider("lmstudio", "LM Studio", "http://127.0.0.1:1234/v1", local=True),
        Provider("custom", "OpenAI compatible", ""),
    )
}
PLAN = Provider("chatgpt", "ChatGPT plan", "https://api.openai.com/v1", "plan")
_MODEL = re.compile(r"[A-Za-z0-9@][A-Za-z0-9_.:/@+-]{0,94}")
_KEY_LIKE = re.compile(r"^(?:sk-|gh[pousr]_|github_pat_|AIza|gsk_|hf_|xai-|pplx-)", re.I)


@lru_cache(maxsize=1)
def openrouter_catalog() -> tuple[dict, ...]:
    path = Path(__file__).resolve().parents[2] / "web/app/benchmark/models.json"
    items = json.loads(path.read_text(encoding="utf-8"))
    if (
        not isinstance(items, list)
        or not items
        or any(
            not isinstance(item, dict)
            or not isinstance(item.get("id"), str)
            or not item["id"].strip()
            for item in items
        )
    ):
        raise ValueError("Expected a non-empty model manifest with model IDs")
    return tuple(items)


ROUTER_IDS = tuple(item["id"] for item in openrouter_catalog())


def valid_slug(value: str) -> bool:
    return bool(
        isinstance(value, str)
        and _MODEL.fullmatch(value)
        and "::" not in value
        and "//" not in value
        and ".." not in value
        and not _KEY_LIKE.match(value)
    )


def model_list(raw: str) -> tuple[str, ...]:
    ids = tuple(dict.fromkeys(s.strip() for s in raw.split(",") if s.strip()))
    if not ids or len(ids) > 48 or not all(map(valid_slug, ids)):
        raise ValueError("Enter 1–48 valid model IDs, separated by commas.")
    return ids


def _custom_url() -> str:
    raw = os.getenv("CUSTOM_BASE_URL", "").strip().rstrip("/")
    try:
        url = urlsplit(raw)
        if (
            url.hostname
            and not url.username
            and not url.password
            and not url.query
            and not url.fragment
            and "\\" not in raw
            and not any(c.isspace() for c in raw)
            and (
                url.scheme == "https"
                or (url.scheme == "http" and url.hostname in {"127.0.0.1", "localhost", "::1"})
            )
        ):
            return raw
    except ValueError:
        pass
    return ""


@dataclass(frozen=True)
class Route:
    provider: Provider
    model: str
    key: str = field(repr=False, default="")
    source: str = "server"
    profile: str = ""
    display: str = ""

    @property
    def id(self) -> str:
        if (
            self.source == "server"
            and self.provider.id == "openrouter"
            and self.model in ROUTER_IDS
        ):
            return self.model
        prefix = self.provider.id
        if self.source == "session":
            prefix += ".studio"
        if self.profile:
            prefix += "." + self.profile
        return prefix + "::" + self.model

    def public(self) -> dict[str, str]:
        return {
            "id": self.id,
            "provider": self.provider.id,
            "providerName": self.provider.name,
            "label": self.display or self.model,
            "source": self.source,
        }


def server_routes() -> list[Route]:
    if os.getenv("PROMPTC_LAB_ENABLED", "").strip().lower() not in {"true", "1"}:
        return []
    routes = []
    selection = os.getenv("PROMPTC_PROVIDERS", "openrouter")
    for name in dict.fromkeys(p.lower().strip() for p in selection.split(",")):
        provider = PROVIDERS.get(name)
        if not provider:
            continue
        if name == "custom":
            base = _custom_url()
            if not base:
                continue
            provider = Provider(name, provider.name, base)
        if provider.account:
            try:
                provider = provider.scoped(os.getenv(f"{name.upper()}_ACCOUNT", "").strip())
            except ValueError:
                continue
        key = os.getenv(provider.key_env, "").strip()
        if not provider.local and not has_openrouter_key(key):
            continue
        raw = os.getenv(provider.models_env, "").strip()
        if name == "openrouter" and not raw:
            ids = ROUTER_IDS
        else:
            try:
                ids = model_list(raw)
            except ValueError:
                continue
        if key and any(key in slug for slug in ids):
            continue
        routes.extend(Route(provider, slug, key) for slug in ids)
    return routes


# Only the loopback studio launcher attaches private sessions. Hosted FastAPI
# processes never look for local ChatGPT credentials or browser-supplied keys.
class Connections:
    def __init__(self):
        self._lock = RLock()
        self._sessions: dict[str, tuple[Route, ...]] = {}
        self.plan = None

    def update(self, provider_id: str, routes: tuple[Route, ...]) -> None:
        with self._lock:
            if routes:
                self._sessions[provider_id] = routes
            else:
                self._sessions.pop(provider_id, None)

    def routes(self) -> dict[str, Route]:
        with self._lock:
            session = [r for group in self._sessions.values() for r in group]
        if self.plan is not None:
            session.extend(self.plan.routes())
        return {r.id: r for r in [*server_routes(), *session]}

    def resolve(self, identifier: str) -> Route:
        route = self.routes().get(identifier)
        if not route:
            raise ValueError("This model is no longer available. Check AI connections.")
        return route


connections = Connections()


def supported_model(identifier: str | None) -> bool:
    # Preserve validation of historical OpenRouter requests even when live calls
    # are disabled. The opt-in and allowlist are checked again before billing.
    return bool(identifier) and (identifier in ROUTER_IDS or identifier in connections.routes())


def provider_id(identifier: str) -> str:
    if "::" not in identifier:
        return "openrouter"
    return identifier.split("::", 1)[0].split(".", 1)[0]
