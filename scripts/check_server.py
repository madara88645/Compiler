"""Smoke-test a local Prompt Compiler server without provider calls."""

from __future__ import annotations

import argparse
import sys

import httpx


def check(client: httpx.Client) -> None:
    client.get("/health").raise_for_status()
    result = client.post(
        "/compile",
        json={
            "text": "Write a short testing checklist for a documentation change.",
            "v2": False,
            "diagnostics": False,
            "render_v2_prompts": True,
        },
    )
    result.raise_for_status()
    payload = result.json()
    if not isinstance(payload, dict) or not (
        payload.get("expanded_prompt_v2") or payload.get("expanded_prompt")
    ):
        raise ValueError("Missing compiled prompt.")
    status = client.get("/benchmark/lab/status")
    status.raise_for_status()
    print("Health and deterministic compile passed.")
    print("Live Agent Lab calls:", "enabled" if status.json().get("enabled") else "disabled")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8080, help="Local API port (default 8080)")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("Expected a port between 1 and 65535.")
    try:
        with httpx.Client(
            base_url=f"http://127.0.0.1:{args.port}", timeout=20, trust_env=False
        ) as client:
            check(client)
    except (httpx.HTTPError, ValueError, AttributeError) as error:
        print(f"Local check failed. {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
