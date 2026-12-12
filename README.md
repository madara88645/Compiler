# Prompt Compiler

**Find out which instructions actually help your agent.** Write the task once. Test it with and without project context and reusable skills. Keep the smallest setup that passes your checks.

[Try Agent Lab](https://prcompiler.com/lab) · [Open the compiler](https://prcompiler.com) · [Watch the tour](https://prcompiler.com/tour) · [Türkçe](README.tr.md)

[![Prompt Compiler product tour. Three layers show the prompt, context and skill.](web/public/tour/cover.jpg)](https://prcompiler.com/tour)

[Watch with chapters and English or Turkish captions](https://prcompiler.com/tour) · [Download MP4 · 1 min 15 sec](https://github.com/madara88645/Compiler/raw/refs/heads/main/web/public/tour/compiler.mp4) · [English captions](web/public/tour/en.vtt) · [Turkish captions](web/public/tour/tr.vtt)

English is the default. Choose **Türkçe** at the bottom of the navigation menu to save a Turkish interface in this browser. Your prompts, files and recorded replies keep their original language.

## Try one task

Open the [worked example](https://prcompiler.com/lab). You can explore every reply without signing in or spending credits.

> Write a short release note for offline search. Explain how to open it and where the data stays.

The context supplies the release number, keyboard shortcut and data location. The skill says how to present them. Agent Lab checks each answer for four phrases — `offline search`, `2.4`, `Ctrl + K` and `on device`.

| Inputs | Example A | Example B |
| --- | ---: | ---: |
| Prompt only | 1 of 4 | 2 of 4 |
| Prompt + context | 3 of 4 | 4 of 4 |
| Prompt + skill | 2 of 4 | 1 of 4 |
| Prompt + context + skill | 4 of 4 | 4 of 4 |

**What can you conclude?** In this example, B meets every check with context alone. Adding the skill helps A meet the fourth check. Select a bar to read the reply. A phrase check can miss a good paraphrase or accept an incorrect sentence.

These are [fictional replies](web/lib/lab/example.ts). To evaluate a real agent, choose **Use setup**, record new replies and repeat the trials. Results apply to the tasks and versions you tested.

**Try it with your own assistant** using [meeting notes](https://prcompiler.com/lab?task=meeting-notes&lang=en) or a [mobile menu bug](https://prcompiler.com/lab?task=mobile-menu&lang=en). Both start with four empty trials. The [step-by-step guide](docs/agent-lab.md) includes a checklist and explains how to score a reply.

<details>
<summary>Watch a short preview in this README</summary>

[![Entering a task, adding context and a skill, then inspecting a sample response in Agent Lab](docs/images/demo.gif)](https://prcompiler.com/tour)

</details>

## How to use

1. **Build a brief** in [Compiler](https://prcompiler.com). Put the request in **Prompt**, relevant facts in **Context** and reusable instructions in **Skill**. Turn on **Rules only**, compile and inspect the combined text, system instructions, plan and safety information.
2. **Choose success checks** with **Compare in Agent Lab**. Write one per line. Use `!` for text to exclude and `?` for a decision a person must verify. Include at least one check that tests whether the answer is actually useful.
3. **Run a fair comparison.** In **Agents**, copy each input to a fresh session of the same agent version and record its reply. Keep the repository revision, tools and permissions fixed. For installed skills, record whether the agent actually loaded the file. Leave unobserved activation unknown.
4. **Decide what to keep.** Inspect the individual misses, token estimates, time and edits. Repeat close results. Save useful trials to **Project memory** or export the experiment before clearing browser storage.

**Live models** sends text to a selected model. **Agents** records work you ran in an editor or CLI. Selecting Codex or Claude Code in a recorded experiment never starts that agent. You can import existing Codex JSONL and Claude Code JSON results.

## Choose a tool

| I want to… | Start here | See it |
| --- | --- | --- |
| Turn a rough request into a reviewable brief | [Compiler](https://prcompiler.com) | [Compiled prompt](docs/images/compiler.jpg) |
| Measure the effect of context and skills | [Agent Lab](https://prcompiler.com/lab) | [Comparison](docs/images/agent-lab.jpg) |
| Remove repetition and inspect the diff | [Token Optimizer](https://prcompiler.com/optimizer) | [Token estimates](docs/images/token-optimizer.jpg) |
| Review two answers blind or compare raw and compiled prompts | [Benchmark](https://prcompiler.com/benchmark) | [Recorded replies](docs/images/benchmark.jpg) |
| Define an agent’s scope, permissions and handoff | [Agent Generator](https://prcompiler.com/agentic-coding/agents) | [Agent files](docs/images/agent-generator.jpg) |
| Write a `SKILL.md` and test when it activates | [Skill Generator](https://prcompiler.com/agentic-coding/skills) | [Skill files](docs/images/skill-generator.jpg) |
| Connect an account or local model | [AI connections](https://prcompiler.com/connections) | [Personal studio](docs/images/ai-connections.jpg) |

For a longer project, pin a task and acceptance criteria in [Project memory](https://prcompiler.com/workspace). Export instructions for the target editor. Use [Review center](https://prcompiler.com/review) to check pull requests against the task and [PR Safety](docs/pr-safety.md) to review change risk. These reports leave the merge decision with you.

## Running the app

### Personal studio

Use a source checkout with Python 3.10+ and Node.js 22 or newer. You can skip the clone if you already have the repository.

```sh
git clone https://github.com/madara88645/Compiler.git
cd Compiler
python -m venv .venv
source .venv/bin/activate
python -m pip install -e .
npm --prefix web ci
npm --prefix web run build
promptc studio
```

In Windows PowerShell use `.venv\Scripts\Activate.ps1` for activation. Open [AI connections](http://127.0.0.1:3000/connections) on the same computer. Stop both processes with Ctrl+C. After the first build, activate the environment and run `promptc studio` again. Rebuild when the web code changes.

### Environment setup

| Connection | How to start |
| --- | --- |
| No model | Turn on **Rules only** in Compiler, use the browser optimizer or compare recorded trials. No key required. |
| ChatGPT plan | In the personal studio, choose **Continue with ChatGPT** and grant plan access. Eligible requests use plan allowance or credits. |
| API key | Select one of 25 providers, enter a temporary key, choose a text model and add the connection. **Send test** is a separate, potentially billable step. |
| Local model | Start Ollama or LM Studio on your computer, then load its model list. |
| Shared server or compatible gateway | Set the server’s provider allowlist and model IDs using the [connection guide](docs/connections.md). |

OpenAI API billing and ChatGPT plan usage are separate. Personal sign-in is available on the loopback studio for eligible accounts. The hosted app never asks visitors for provider keys. Provider support and model access vary by account.

**Before sharing a server**, set access controls and spending limits. Legacy compilation can use `OPENROUTER_API_KEY` even with shared lab calls disabled. The **Rules only** option still sends the brief to the compiler API. Context uploads, browser drafts and exported trials can contain private material. [Storage, permissions and request limits](docs/connections.md)

### CLI and development

For just the published command-line compiler, install `prcompiler` with pipx. The personal web studio requires the source setup above.

```sh
pipx install prcompiler
promptc compile "Turn these meeting notes into decisions and open questions." --quiet
```

To edit the app, activate the virtual environment and run `make install` followed by `make dev` from the repository root. This starts the normal development servers on ports 3000 and 8080. Stop the personal studio first if the port is occupied. On Windows, `start_app.bat` starts the development app.

| Check | Command |
| --- | --- |
| API and deterministic compile | `make check-server` with the development API running |
| Ruff, TypeScript and ESLint | `make check` |
| Python and web suites without live model calls | `make test` |
| Production web build | `make build` |

## Guides and integrations

- [CLI commands](docs/cli.md) · [Web development](web/README.md) · [API configuration](.env.example)
- [VS Code](integrations/vscode-extension/README.md) · [MCP server](integrations/mcp-server/README.md) · [Browser extension](extension/README.md)
- [Agent and skill design notes](docs/evaluations/agent-practices-2026-12.md) · [Review replay cases](docs/evaluations/review-center.md) · [PR Safety GitHub Action](docs/pr-safety-github-action.md)
- [Agent Lab walkthrough](docs/agent-lab.md) · [Onboard a contributor](https://prcompiler.com/lab?task=compiler&lang=en) · [Three unscored experiments](docs/evaluations/compiler-starter.json)

## License

[Apache 2.0](LICENSE) · [Third-party notices](NOTICE)
