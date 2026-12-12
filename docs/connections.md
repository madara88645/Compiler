# AI connections

[English overview](../README.md) · [Türkçe kurulum](../README.tr.md#yapay-zekâ-bağlantısı) · [Product tour](https://prcompiler.com/tour)

You can turn on **Rules only** in Compiler, inspect the Agent Lab sample, compare recorded replies and use the browser optimizer without signing in. For a live request, choose who supplies the model.

| Where you run Prompt Compiler | What you can connect | Who covers live usage |
| --- | --- | --- |
| [Public site](https://prcompiler.com/connections) or normal web server | Models enabled by the operator | Server operator |
| Personal studio on your computer | Eligible ChatGPT account, session API key, local runtime or configured server models | The selected account or connection |
| Your own API server | A list of approved models per provider, plus a trusted compatible endpoint | Server operator |

**Rules only** skips model inference for compilation and quality analysis. With the switch off, the server default can use OpenRouter credits. If a model request fails, check usage before retrying. A missing reply can still cost credits. The web compiler still sends the text to your Prompt Compiler API. Keep private work on a computer you control. Context library uploads send files to the API. Browser optimizer edits run in the browser.

## Start the personal studio

Use a trusted checkout of this repository, Python 3.10 or newer, and Node.js 22 LTS or newer. The web build is required even if you previously installed the command-line tool from PyPI.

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

On Windows PowerShell, replace the activation line with `.venv\Scripts\Activate.ps1`. If the project is already on your computer, start in its root and skip the clone. Rebuild after pulling web changes.

1. Open [127.0.0.1:3000/connections](http://127.0.0.1:3000/connections) on that computer. Look for **Personal studio**. Use `promptc studio --port 3318` if port 3000 is busy.
2. Add one connection below. Return to Compiler or Agent Lab after connecting. Refresh an already open tab to reload its model list.
3. Optionally select **Send test**. It sends “Reply with the single word Ready.” to the selected model. **This uses one request and can consume credits or plan allowance.**
4. Press Ctrl+C in the terminal to stop both services. To start again, activate the same Python environment and run `promptc studio` from the repository root.

Use the exact `127.0.0.1` URL printed by the launcher. Keep the studio on loopback. A tunnel, shared proxy, port forward or shared OS account would break its single-user trust model. Running `npm run dev` or the standard API by itself opens the normal server interface.

## Continue with ChatGPT

Choose **Continue with ChatGPT** in the personal studio. Complete the browser sign-in with OpenAI, select a workspace and review the permission to use your plan. Prompt Compiler only lists models visible to the selected account. Eligibility and availability are determined by OpenAI and workspace policy.

- OpenAI separates sign-in and plan usage. If you declined plan access, you can opt in later with **Enable plan usage**. You can also continue using **Rules only**.
- Look for **Using ChatGPT plan** beside a model selection. **Manage usage** opens [ChatGPT usage settings](https://chatgpt.com/settings/usage). Check both plan and app limits. A limit pauses requests using that account. Check usage, then select **Refresh models**.
- After a restart, select **Refresh models** to fetch the current catalog. Each registration has its own label. Switching the active registration replaces its model list. An unavailable selection cannot charge another account.
- **Sign out** attempts to revoke the renewable session, then removes that registration’s local tokens. If revocation cannot be confirmed, also disconnect the app in ChatGPT settings. The saved account label, identity, client ID and host ID are retained for future sign-ins.

This uses OpenAI’s [open-source sign-in flow](https://developers.openai.com/siwc/token-sharing-open-source) with a one-time loopback callback, PKCE and verified ID tokens. OpenAI grants `chatgpt.tokens.use.direct` separately. Eligible inference uses the [Responses API](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) with `store: false` and streaming. This permission does not provide access to ChatGPT conversation history. Each request includes the text needed for that task. The [preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) include no client-specified output token cap on this route.

The hosted app leaves personal sign-in disabled. OpenAI has a separate process for remotely hosted services. Using **OpenAI** in the API-key list draws on your API project’s billing, independently of ChatGPT plan usage.

### Local storage

Refresh credentials are sensitive. The studio uses a local JSON file with OS access controls, without application-level encryption. On Linux and macOS the file is `~/.config/prompt-compiler/chatgpt.json` with mode `0600` inside a private directory. On Windows it is `%LOCALAPPDATA%\prompt-compiler\chatgpt.json` under your user account. Keep this directory private and out of repositories, sync tools and support bundles. A lock permits one studio process per profile directory.

## Use a session key or local model

1. Search **Providers**, select the provider and choose **This session**. For Azure, Cloudflare and Qwen, enter the resource identifier only.
2. Enter your API key. For Ollama or LM Studio, start the runtime on the same computer and load a text model first. These entries use the runtime’s standard loopback port and require no key.
3. Choose **Load models** to request a catalog, or type exact model IDs separated by commas. Some accounts cannot list models. Select a model capable of text generation. For Azure use the deployment name.
4. Choose **Add connection**. This installs the selection in the local API’s memory. It does not send a test prompt. **Replace session connection** replaces the model list for this provider. **Disconnect** removes the session entry. The API key is cleared from the form upon saving and is not written to project files or browser storage.

Some tools request JSON. A model that passes the short text test may fail to produce the format required for a skill, an agent or a judge. Check the returned artifact before installing it.

## Configure a shared server

**Protect the server before enabling paid features.** Anyone who can call its public model routes can consume its configured budget. Apply deployment access controls and provider spending limits. Never place secrets in `NEXT_PUBLIC_*` variables, web bundles, prompts or version control.

Set variables in the API process environment or the gitignored repository-root `.env`. Use **AI connections → Server → Copy settings** for any one provider. Combine provider IDs in one comma-separated list. Restart the API after changing settings.

```dotenv
PROMPTC_LAB_ENABLED=true
PROMPTC_PROVIDERS=openai,anthropic,ollama
OPENAI_MODELS=your-openai-text-model
ANTHROPIC_MODELS=your-anthropic-text-model
OLLAMA_MODELS=your-loaded-model
BENCHMARK_DAILY_RUN_LIMIT=20
```

Supply `OPENAI_API_KEY` and `ANTHROPIC_API_KEY` privately through your environment or secret manager. Replace model placeholders with exact IDs from the corresponding account. Each provider accepts 1–48 model IDs. A missing key, invalid identifier or missing required account setting disables that entry. Local runtimes use the machine running the API. Check `GET /connections/catalog` for the resulting provider list and public model IDs.

**Existing OpenRouter installations** retain their original default compiler behavior. Setting `OPENROUTER_API_KEY` can enable legacy AI compilation and analysis even when `PROMPTC_LAB_ENABLED=false`. Leave it unset for a model-free installation. An enabled OpenRouter catalog uses the [built-in models](../web/app/benchmark/models.json) when `OPENROUTER_MODELS` is blank. The server opt-in controls shared live models. Personal studio connections are separate.

### Provider catalog

Each entry uses the uppercase provider ID followed by `_API_KEY` and `_MODELS`. For example, `groq` uses `GROQ_API_KEY` and `GROQ_MODELS`. The additional `_ACCOUNT` setting replaces only the marked resource identifier. Azure uses its resource name, Cloudflare its account ID and Qwen its Singapore workspace ID.

| Provider | ID for `PROMPTC_PROVIDERS` | Protocol | API base or extra setting |
| --- | --- | --- | --- |
| OpenRouter | `openrouter` | Chat Completions | `https://openrouter.ai/api/v1` |
| OpenAI | `openai` | Responses | `https://api.openai.com/v1` |
| Anthropic | `anthropic` | Messages | `https://api.anthropic.com/v1` |
| Google Gemini | `gemini` | Chat Completions | `https://generativelanguage.googleapis.com/v1beta/openai` |
| Mistral AI | `mistral` | Chat Completions | `https://api.mistral.ai/v1` |
| DeepSeek | `deepseek` | Chat Completions | `https://api.deepseek.com` |
| Groq | `groq` | Chat Completions | `https://api.groq.com/openai/v1` |
| xAI | `xai` | Chat Completions | `https://api.x.ai/v1` |
| Together AI | `together` | Chat Completions | `https://api.together.ai/v1` |
| Fireworks AI | `fireworks` | Chat Completions | `https://api.fireworks.ai/inference/v1` |
| Cerebras | `cerebras` | Chat Completions | `https://api.cerebras.ai/v1` |
| Cohere | `cohere` | Chat Completions | `https://api.cohere.ai/compatibility/v1` |
| Perplexity Orchestrator | `perplexity` | Chat Completions | `https://api.perplexity.ai/orchestrator/v1` |
| NVIDIA NIM | `nvidia` | Chat Completions | `https://integrate.api.nvidia.com/v1` |
| Hugging Face | `huggingface` | Chat Completions | `https://router.huggingface.co/v1` |
| SambaNova | `sambanova` | Chat Completions | `https://api.sambanova.ai/v1` |
| Moonshot AI | `moonshot` | Chat Completions | `https://api.moonshot.ai/v1` |
| DeepInfra | `deepinfra` | Chat Completions | `https://api.deepinfra.com/v1/openai` |
| MiniMax | `minimax` | Chat Completions | `https://api.minimax.io/v1` |
| Z.ai | `zai` | Chat Completions | `https://api.z.ai/api/paas/v4` |
| SiliconFlow | `siliconflow` | Chat Completions | `https://api.siliconflow.com/v1` |
| Vercel AI Gateway | `vercel` | Chat Completions | `https://ai-gateway.vercel.sh/v1` |
| Azure OpenAI | `azure` | Responses | `https://AZURE_ACCOUNT.openai.azure.com/openai/v1` |
| Cloudflare Workers AI | `cloudflare` | Chat Completions | `https://api.cloudflare.com/client/v4/accounts/CLOUDFLARE_ACCOUNT/ai/v1` |
| Qwen · Singapore | `qwen` | Chat Completions | `https://QWEN_ACCOUNT.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1` |
| Ollama | `ollama` | Chat Completions | `http://127.0.0.1:11434/v1` |
| LM Studio | `lmstudio` | Chat Completions | `http://127.0.0.1:1234/v1` |
| OpenAI compatible | `custom` | Chat Completions | `CUSTOM_BASE_URL` |

Use `custom` for a trusted OpenAI-compatible gateway that accepts bearer authentication and Chat Completions. Set `CUSTOM_BASE_URL` to the base path, `CUSTOM_API_KEY` to the gateway key and `CUSTOM_MODELS` to its model IDs. The server appends `/chat/completions`. Only HTTPS or loopback HTTP are accepted. Only an operator can set the URL. A region-specific base or a gateway with a different authentication scheme may need its own adapter.

The catalog describes implemented text request formats. Model capabilities, regional endpoints and account permissions vary. The [transport tests](../tests/test_connections.py) use simulated responses. They do not certify every live account or model.

## Limits and recorded results

`BENCHMARK_DAILY_RUN_LIMIT` counts request units **per API process**, resetting at UTC midnight or restart. The default is 10,000. Zero restores the default. Use provider controls for a hard billing limit.

| Operation with an explicitly selected model | Units reserved |
| --- | --- |
| Connection test, compile, analysis, trial, assistant reply or generation | 1 per request |
| Optimization | 1, up to 2 with an English variant |
| Web benchmark | 3, or 4 with reverse-order judging |

An interrupted request may still be billed. Check usage before retrying. Unknown prices remain unavailable. Estimated input tokens exclude any unreported provider overhead. A live text-model comparison sends the prompt to the selected model. To evaluate actual editor behavior, run the exported trials in the target agent and record its outputs and activation evidence in Agent Lab.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Only **Server** appears | Start `promptc studio` from the source checkout and use the address it prints. |
| Sign-in returns to a closed page | Keep the studio running, use a browser on the same computer and restart sign-in after a timeout. Never share a callback URL. |
| No models appear | Check permissions, the active account, exact IDs and the API restart. A session key has to be re-entered after stopping the studio. |
| The local model cannot connect | Confirm Ollama listens on `127.0.0.1:11434` or LM Studio on `127.0.0.1:1234`. A hosted server cannot reach a laptop’s loopback. |
| No budget or access | Check the provider dashboard or ChatGPT’s **Manage usage**. Select another connection only if you want to change billing. |
