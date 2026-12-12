# Prompt Compiler Web

Use Node.js 22.12 or newer with npm and the checked-in `package-lock.json`. Start the Python API on port 8080 from the repository root, or use `make dev` there to launch both servers.

```sh
npm ci
npm run dev
```

## Local routes

| Path | What to try |
|---|---|
| `/` | Build a prompt from the task, context and skill. Compare revisions in Agent Lab. |
| `/tour` | Watch the chaptered walkthrough with English and Turkish captions. |
| `/connections` | Inspect configured models and server setup. Use `promptc studio` from the repository root for personal sign-in or temporary keys. |
| `/lab` | Inspect illustrative scores, select New experiment or load a trial kit. |
| `/lab?task=compiler` | Start eight unscored Codex and Claude Code trials. The task and Guide start in English by default. |
| `/workspace` | Pin an agreement, check commands, export agent instructions, save or restore sessions. |
| `/review` | Review a queue, check overlap or compare a PR with a pinned task. |
| `/benchmark` | Compare raw and compiled outputs with a sample or opt-in text models. |

[Walkthrough](../docs/agent-lab.md) · [Türkçe](../docs/agent-lab-tr.md)

## Interface language

English is the source language. A fresh visit uses English regardless of browser settings. The language selector in the sidebar and mobile menu saves `en` or `tr` in `localStorage` under `compiler.language`. A link such as `/lab?task=meeting-notes&lang=tr` overrides that preference for the visit. Opening the link alone leaves the saved value intact.

The root layout renders English HTML. `LanguageProvider` restores a selection after hydration and loads the Turkish catalog on demand. Use `useMessages()` in a client component to translate complete UI messages. Add Turkish text under `lib/i18n/tr/`, preserving named placeholders. Missing strings fall back to English. Keep form values, model IDs, generated files, agent traces and serialized data separate from translated labels.

Changing the language updates the worked example and captions. An editable task is initialized once. Language changes preserve the current draft and any recorded work. The generator's output language is a separate choice.

## Verification

```sh
npm run typecheck
npm run lint
npm test
npm run test:contracts
npm run build
```

The contract tests cover the shared API client, Next.js proxies, model metadata, policy badges and font sources. For a fast experiment regression run, use `npm test -- lib/lab app/lab`. Unit tests use local data and stubbed model calls.

## Architecture and privacy

- `app/hooks/useCompiler.ts` owns compilation and security-review resume logic. `app/hooks/useContextManager.ts` manages uploads, retrieval and context selection.
- `lib/api/promptc.ts` normalizes API responses. `lib/lab` contains the experiment planner, scoring, file exports, browser-local snapshots and cross-task evidence.
- Browser calls use same-origin `app/**/route.ts` proxies. On the Next.js server, set `INTERNAL_API_URL` to override `NEXT_PUBLIC_API_URL` and the local default `http://127.0.0.1:8080`.
- Keep shared keys on the API server. Never place a key in a `NEXT_PUBLIC_*` variable. Check `GET /benchmark/lab/status` for available models. Shared trials require `PROMPTC_LAB_ENABLED=true` and configured providers. The public app cannot accept personal credentials. Local `promptc studio` creates a private loopback bridge for personal connections. Legacy authenticated integrations still use `/benchmark/run`. [Setup, limits and privacy](../docs/connections.md)
- The recorded mode never launches a coding agent. JSON imports have to match the trial IDs, agent, prompt, skill files and checks. Export a snapshot backup to retain human ratings across browsers. Session handoffs use tab storage to avoid putting prompt text in URLs.
- `/rag/search` returns canonical items shaped like `{ path, snippet, score }`. `/rag/upload` returns canonical ingest metadata and may also include compatibility fields.
