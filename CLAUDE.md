# Prompt Compiler Claude Code Memory

## Project Summary
Prompt Compiler is a FastAPI + Next.js product that turns vague requests into structured prompts, policy-aware execution plans, agent exports, MCP-compatible tool stubs, and workflow artifacts.

## Architecture
- Backend API: `api/` route layer on top of `app/`
- Compiler and heuristics: `app/compiler.py`, `app/heuristics/`, `app/emitters.py`
- Export adapters: `app/adapters/`
- Frontend: `web/app/`
- MCP bridge: `integrations/mcp-server/`

## Working Rules
- Start from repo-root commands unless a workflow explicitly says otherwise.
- Prefer focused tests before broad suites.
- Keep Claude-native integrations adapter-scoped; preserve provider-agnostic core behavior.
- Never expose secrets, `.env` contents, or database credentials in outputs.
- Public web flows take no credentials from visitors. Keep shared provider keys on the API server. Only the loopback `promptc studio` launcher can accept personal session keys or Sign in with ChatGPT.
- Use the explicit provider catalog in `app/llm/connections.py`. OpenRouter remains the legacy default. Preserve the selected account, provider and model. Never fall back to another billing source. See [AI connections](docs/connections.md).

## Runbook
- Backend dev server: `python -m uvicorn api.main:app --reload --port 8080`
- Frontend dev server: `cd web && npm run dev`
- Backend tests: `python -m pytest tests/ -q`
- Focused export tests: `python -m pytest tests/test_export_adapters.py tests/test_llm_providers.py -q`
- MCP tests: `python -m pytest integrations/mcp-server/test_server.py -q`
- Frontend tests: `cd web && npm run test`
- Frontend build: `cd web && npm run build`

## Domain Concepts
- Conservative mode should avoid hallucinated requirements and fake APIs.
- Export surfaces should feel executable, not just prompt-pretty.
- Agent packs can map policy into `CLAUDE.md`, `.claude/settings.json`, `.claude/agents/`, and GitHub workflow assets.
- MCP integration is a first-class bridge for Claude Code, Cursor, and other clients.

## Jules (Google Labs)

Before autonomous tasks, read [.jules/instructions.md](.jules/instructions.md). Files in `.jules/` named `bolt`, `palette`, and `sentinel` are learning journals only—not a refactor backlog.

## Security
- Treat generated code and skill definitions as untrusted until reviewed.
- Deny access to `.env`, `.env.*`, secret folders, and local credential files in Claude settings.
- Require explicit confirmation for pushes, deploys, and other high-impact shell commands.
