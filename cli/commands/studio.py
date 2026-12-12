"""Run the web app and its personal account bridge on IPv4 loopback only."""

from __future__ import annotations

import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import threading

import typer


def studio(port: int = typer.Option(3000, min=1024, max=65535)):
    """Start a private, local Prompt Compiler with ChatGPT and session API keys."""
    import uvicorn
    from filelock import Timeout

    from api.main import app
    from app.llm.connections import connections
    from app.llm.plan_store import PlanStore

    web = Path.cwd() / "web"
    node = shutil.which("node")
    if (
        not node
        or not (web / ".next/BUILD_ID").is_file()
        or not (web / "node_modules/next/dist/bin/next").is_file()
    ):
        typer.echo(
            "From the repository root, run npm --prefix web ci and npm --prefix web run build first.",
            err=True,
        )
        raise typer.Exit(1)
    # Private data must never be discovered from the repository or an HTTP request.
    root = Path(os.environ["LOCALAPPDATA"]) if os.name == "nt" else Path.home() / ".config"
    folder = root / "prompt-compiler"
    if folder.resolve().is_relative_to(Path.cwd().resolve()):
        typer.echo("The profile directory must be outside the project.", err=True)
        raise typer.Exit(1)
    try:
        store = PlanStore(folder)
    except Timeout:
        typer.echo("A personal studio is already running. Close it first.", err=True)
        raise typer.Exit(1)
    except (ValueError, OSError):
        typer.echo("Could not open the private Prompt Compiler settings directory.", err=True)
        raise typer.Exit(1)

    origin = f"http://127.0.0.1:{port}"
    bridge = secrets.token_urlsafe(48)
    connections.plan = store
    app.state.studio_secret = bridge
    app.state.studio_origin = origin
    child = None
    try:
        with socket.create_server(("127.0.0.1", 0)) as sock:
            endpoint = f"http://127.0.0.1:{sock.getsockname()[1]}"
            env = {
                k: v
                for k, v in os.environ.items()
                if k.upper()
                in {
                    "PATH",
                    "HOME",
                    "TEMP",
                    "TMP",
                    "TMPDIR",
                    "SYSTEMROOT",
                    "USERPROFILE",
                    "WINDIR",
                    "LOCALAPPDATA",
                    "PATHEXT",
                    "LANG",
                    "APPDATA",
                    "COMSPEC",
                }
            }
            env.update(
                NODE_ENV="production",
                NEXT_TELEMETRY_DISABLED="1",
                INTERNAL_API_URL=endpoint,
                PROMPTC_STUDIO_BRIDGE=bridge,
                PROMPTC_STUDIO_ORIGIN=origin,
            )
            config = uvicorn.Config(app, access_log=False, proxy_headers=False, log_level="warning")
            server = uvicorn.Server(config)
            child = subprocess.Popen(
                [
                    node,
                    "node_modules/next/dist/bin/next",
                    "start",
                    "-H",
                    "127.0.0.1",
                    "-p",
                    str(port),
                ],
                cwd=web,
                env=env,
            )

            def monitor():
                child.wait()
                server.should_exit = True

            threading.Thread(target=monitor, daemon=True).start()
            typer.echo(f"Private studio at {origin}/connections · Press Ctrl+C to stop.")
            server.run(sockets=[sock])
            if child.poll() not in (None, 0):
                raise typer.Exit(1)
    finally:
        if child and child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
        store.close()
        connections.plan = None
        app.state.studio_secret = None
        app.state.studio_origin = None
