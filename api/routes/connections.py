"""Public setup information and a private local-only account bridge."""

from __future__ import annotations

import json

import anyio
from fastapi import APIRouter, Depends, HTTPException, Request, Response

from api.auth import rate_limit_by_ip
from app.llm.connections import PROVIDERS, Route, connections, model_list
from app.llm.inference import ModelError, list_models
from app.llm.openrouter_models import has_openrouter_key
from app.llm.plan_auth import begin_login

router = APIRouter(prefix="/connections", tags=["AI connections"])


@router.get("/catalog")
def catalog(request: Request, response: Response):
    response.headers["Cache-Control"] = "private, no-store"
    private = getattr(request.app.state, "studio_origin", None) and connections.plan is not None
    return {
        "personal": bool(private),
        "providers": [
            {
                "id": p.id,
                "name": p.name,
                "keyEnv": p.key_env,
                "modelsEnv": p.models_env,
                "local": p.local,
                "account": p.account,
                "protocol": p.protocol,
            }
            for p in PROVIDERS.values()
        ],
        "models": [r.public() for r in connections.routes().values()],
        "plan": connections.plan.public() if private else None,
    }


def _apply(action: str, data: dict, origin: str) -> dict:
    profile = data.get("profile", "")
    store = connections.plan
    if action == "sign-in":
        return {
            "url": begin_login(store, origin + "/connections", profile, data.get("consent") is True)
        }
    if action == "select":
        store.select(profile)
    elif action == "refresh":
        store.discover(profile)
    elif action == "sign-out":
        return {"revoked": store.sign_out(profile)}
    elif action in {"discover", "connect", "disconnect"}:
        provider = PROVIDERS.get(data.get("provider"))
        if not provider or provider.id == "custom":
            raise ModelError("Select a supported provider.")
        if action == "disconnect":
            connections.update(provider.id, ())
            return {}
        provider = provider.scoped(data.get("account", ""))
        key = data.get("key", "").strip()
        if provider.local:
            key = ""
        elif (
            not has_openrouter_key(key)
            or len(key) > 4096
            or not key.isascii()
            or not key.isprintable()
            or " " in key
        ):
            raise ModelError("Enter a valid API key for this provider.")
        if action == "discover":
            return {"items": list_models(Route(provider, "", key))}
        ids = model_list(data["models"])
        if key and any(key in slug for slug in ids):
            raise ModelError("Enter only model IDs in the model field.")
        connections.update(
            provider.id, tuple(Route(provider, slug, key, "session") for slug in ids)
        )
    else:
        raise ModelError("Unknown connection action.")
    return {}


@router.post("/manage", dependencies=[Depends(rate_limit_by_ip)], include_in_schema=False)
async def manage(request: Request, response: Response):
    origin = getattr(request.app.state, "studio_origin", None)
    if (
        not origin
        or connections.plan is None
        or not getattr(request.app.state, "studio_secret", None)
    ):
        raise HTTPException(404, "Personal connections require promptc studio on your computer.")
    # Never reflect a request body or Pydantic validation input containing a key.
    response.headers["Cache-Control"] = "private, no-store"
    if request.headers.get("content-type", "").split(";")[0] != "application/json":
        raise HTTPException(415, "Expected JSON.")
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > 16_384:
            raise HTTPException(413, "Connection details are too large.")
        raw.extend(chunk)
    try:
        data = json.loads(raw)
        return await anyio.to_thread.run_sync(_apply, data["action"], data, origin)
    except ModelError as exc:
        raise HTTPException(400, str(exc)) from None
    except (TypeError, ValueError, KeyError, AttributeError, RecursionError):
        raise HTTPException(422, "Check your provider, model IDs and sign-in details.") from None
    except Exception:
        raise HTTPException(
            502, "Connection failed. Check the provider or try a model ID manually."
        ) from None
