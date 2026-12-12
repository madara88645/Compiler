"""Text-only transports for explicitly selected models. No retries or fallback keys."""

from __future__ import annotations

import json
import math
from typing import Any

import httpx

from .connections import Route, connections, valid_slug
from .openrouter_models import prepare_openrouter_model


class ModelError(RuntimeError):
    """A short, safe public description. Never include upstream bodies or headers."""


def _headers(route: Route) -> dict[str, str]:
    if route.provider.protocol == "messages":
        return {"x-api-key": route.key, "anthropic-version": "2023-06-01"}
    if route.provider.protocol == "plan":
        if connections.plan is None:
            raise ModelError("Reconnect your ChatGPT account in AI connections.")
        key = connections.plan.access_token(route.profile)
    else:
        key = route.key
    return {"Authorization": f"Bearer {key}"} if key else {}


def _error(route: Route, status: int, data: dict) -> None:
    error = data.get("error", {})
    code = error.get("code") if isinstance(error, dict) else None
    if route.provider.protocol == "plan" and connections.plan is not None:
        connections.plan.failed(route.profile, code)
    if status in {401, 403}:
        raise ModelError("Access denied. Check the connection and model permissions.")
    if status == 429:
        raise ModelError("The provider reached a limit. Check usage before retrying.")
    raise ModelError("The provider could not complete this request. Check the model ID and limits.")


def _check(response: httpx.Response, route: Route) -> None:
    if not response.is_success:
        try:
            error = response.json()
        except ValueError:
            error = {}
        _error(route, response.status_code, error if isinstance(error, dict) else {})


def list_models(route: Route) -> list[dict[str, str]]:
    """Discovery uses only the provider's fixed catalog URL and no prompt."""
    response = httpx.get(
        route.provider.url + "/models", headers=_headers(route), timeout=12, follow_redirects=False
    )
    _check(response, route)
    data = response.json()
    plan = route.provider.protocol == "plan"
    result = []
    seen = set()
    for item in data.get("models" if plan else "data", []):
        if not isinstance(item, dict) or (plan and item.get("visibility") != "list"):
            continue
        slug = item.get("slug" if plan else "id")
        if valid_slug(slug) and slug not in seen:
            seen.add(slug)
            name = item.get("display_name") or item.get("name") or slug
            result.append({"id": slug, "label": str(name)[:120]})
            if len(result) >= 1000:
                break
    if not result:
        raise ModelError("No visible models were found for this connection.")
    return result


def _usage(data: dict, sink: dict | None) -> None:
    if sink is None:
        return
    usage = data.get("usage") or {}
    for source, target in (
        ("input_tokens", "prompt_tokens"),
        ("output_tokens", "completion_tokens"),
        ("prompt_tokens", "prompt_tokens"),
        ("completion_tokens", "completion_tokens"),
        ("total_tokens", "total_tokens"),
        ("cost", "cost"),
    ):
        value = usage.get(source)
        if type(value) is int and 0 <= value < 10**10:
            sink[target] = value
        elif target == "cost" and type(value) is float and math.isfinite(value) and value >= 0:
            sink[target] = value


def _stream(route: Route, body: dict, timeout: float, sink: dict | None) -> str:
    # Only Response API events are accepted. EOF or [DONE] alone is not success.
    with httpx.stream(
        "POST",
        route.provider.url + "/responses",
        headers=_headers(route),
        json=body,
        timeout=timeout,
        follow_redirects=False,
    ) as response:
        if not response.is_success:
            response.read()
            _check(response, route)
        parts: list[str] = []
        size = 0
        for line in response.iter_lines():
            if not line.startswith("data:"):
                continue
            raw = line[5:].strip()
            if raw == "[DONE]":
                break
            event = json.loads(raw)
            kind = event.get("type")
            if kind == "response.output_text.delta":
                text = event["delta"]
                size += len(text)
                if size > 96_000:
                    raise ModelError("The model returned too much text.")
                parts.append(text)
            elif kind in {"response.failed", "response.incomplete", "error"}:
                _error(route, 502, event.get("response") or {"error": event})
            elif kind == "response.completed":
                _usage(event.get("response") or {}, sink)
                return "".join(parts)
    raise ModelError("The model stream ended before completion.")


def request_text(
    route: Route,
    messages: list,
    *,
    json_mode: bool,
    max_tokens: int,
    timeout: float,
    usage: dict | None,
) -> str:
    """Translate a bounded text request into the selected provider's wire format."""
    system = "\n\n".join(m["content"] for m in messages if m["role"] in {"system", "developer"})
    turns = [m for m in messages if m["role"] in {"user", "assistant"}]
    if json_mode:
        system += "\nReturn only a valid JSON object with no markdown or introduction."
    protocol = route.provider.protocol
    body: dict[str, Any] = {"model": route.model}
    if protocol in {"responses", "plan"}:
        body.update(input=turns, store=False)
        if system:
            body["instructions"] = system
        if protocol == "plan":
            # Plan usage only supports streaming and forbids max_output_tokens.
            return _stream(route, {**body, "stream": True}, timeout, usage)
        path = "/responses"
        body["max_output_tokens"] = max_tokens
    elif protocol == "messages":
        path = "/messages"
        body.update(messages=turns, max_tokens=max_tokens)
        if system:
            body["system"] = system
    else:
        path = "/chat/completions"
        prefix = [{"role": "system", "content": system}] if system else []
        body.update(messages=prefix + turns, max_tokens=max_tokens)
        if route.provider.id == "openrouter":
            body["model"] = prepare_openrouter_model(route.model)
            if json_mode:
                body.update(
                    response_format={"type": "json_object"}, provider={"require_parameters": True}
                )
    response = httpx.post(
        route.provider.url + path,
        headers=_headers(route),
        json=body,
        timeout=timeout,
        follow_redirects=False,
    )
    _check(response, route)
    data = response.json()
    _usage(data, usage)
    if protocol == "responses":
        if data.get("status") != "completed":
            raise ModelError("OpenAI did not return a completed response.")
        return "".join(
            piece["text"]
            for item in data["output"]
            if item["type"] == "message"
            for piece in item["content"]
            if piece["type"] == "output_text"
        )
    if protocol == "messages":
        if data.get("stop_reason") not in {"end_turn", "stop_sequence"}:
            raise ModelError("Anthropic did not return a completed response.")
        return "".join(piece["text"] for piece in data["content"] if piece["type"] == "text")
    choice = data["choices"][0]
    if choice.get("finish_reason") not in {"stop", "eos", "end_turn"}:
        raise ModelError("The model did not return a complete text response.")
    return choice["message"]["content"]


def generate_text(route: Route, messages: list, **kwargs) -> str:
    try:
        result = request_text(route, messages, **kwargs)
        if not isinstance(result, str) or not result.strip() or len(result) > 96_000:
            raise ModelError("The provider did not return usable text.")
        return result
    except ModelError:
        raise
    except httpx.TimeoutException:
        raise ModelError("The provider timed out. Check usage before retrying.") from None
    except Exception:
        raise ModelError("Could not read a complete provider response.") from None
