# Designing and testing prompts, context, skills and agents

December 12, 2026 · [Walkthrough](../agent-lab.md) · [64 initial cases](authoring-cases.tsv) · [32 challenge cases](authoring-challenges.tsv) · [48 held-out cases](authoring-holdout.tsv) · [Evaluation script](../../scripts/evaluate_authoring.py) · [Türkçe](agent-practices-2026-12-tr.md)

## Where does an instruction belong?

| Need | Start with | When to change it |
| --- | --- | --- |
| One task and its constraints | A prompt with the outcome, allowed paths and checks | Extract a common procedure when it recurs across tasks. |
| Stable project rules | The client's project instructions, such as `AGENTS.md` | Scope directory-specific rules to the relevant directory. Check for conflicts with inherited instructions. |
| Facts needed for this task | A short context excerpt with source and date | Add material when it fixes a specific miss. Keep the rest available on demand. |
| A repeated procedure | A `SKILL.md` with a trigger, a nearby exclusion, steps and verification | If the agent misses the skill, inspect its description. If it uses the skill and fails, inspect its steps. |
| An independent decision or review | A narrowly scoped agent profile | Specify evidence the reviewer can verify, who may write and when to hand back the result. |

A useful context length and skill count depend on the task and client. Compiler compares the combinations you tested against your checks. Validate a promising setup on other tasks before making it a default.

## How the tools apply these ideas

### Agent profiles and permissions

- [OpenAI subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents) and [AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md) have separate roles. Compiler exports a specialist to `.codex/agents/<name>.toml` with `name`, `description` and `developer_instructions`. The parent session's sandbox and approval rules still apply.
- [Claude Code subagents](https://code.claude.com/docs/en/sub-agents) use `.claude/agents/<name>.md`. The default tools are `Read, Grep, Glob`. Allowing edits adds `Edit, Write` to the worker. The reviewer keeps read-only tools.
- [GitHub Copilot custom agents](https://docs.github.com/en/copilot/reference/custom-agents-configuration) use `.github/agents/<name>.agent.md`. The default tools are `read` and `search`, with optional `edit`. Client and organization settings affect availability.
- Following [Anthropic's agent patterns](https://www.anthropic.com/research/building-effective-agents), the generator starts with one role. An optional reviewer checks the evidence once and returns the findings to the worker. A host client must load and run the profile.
- Agent runtimes such as the [OpenAI Agents API](https://developers.openai.com/api/docs/guides/agents-api/overview) can manage tools and sessions. **Live models** measures a text request. **Agents** records runs from an actual host.

### Skill discovery and context

The [Agent Skills specification](https://agentskills.io/specification), [OpenAI Skills](https://learn.chatgpt.com/docs/build-skills), [Claude Code skills](https://code.claude.com/docs/en/skills) and [Anthropic authoring guide](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) inform the exports. Match the directory to `name`. Use lowercase Latin letters, digits and single hyphens, up to 64 characters. Describe when to use the skill and a similar request to exclude. The specification permits descriptions of up to 1,024 characters. The local generator limits them to 512. Its 500-line warning is an editing suggestion.

[Description optimization](https://agentskills.io/skill-creation/optimizing-descriptions) and [skill evaluation](https://agentskills.io/skill-creation/evaluating-skills) address different questions. **Activation tests** starts with two positive cases and two near misses. Expand to 20 cases with up to three observations per case per target. Expected and unwanted activations have separate denominators. The report covers all three targets. Restore compares file paths and contents. Save any new observations before restoring. Keep some examples separate for final verification.

[Context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) emphasizes the cost of irrelevant material and the timing of retrieval. Agent Lab tries the first 25%, 50%, 75% and the whole excerpt in source order. These are approximate text lengths. It preserves whole words and skips duplicate excerpts. Repeat with a different ordering to distinguish length from the location of a crucial fact.

### Comparison and budget

- [OpenAI's evaluation guide](https://developers.openai.com/api/docs/guides/evaluation-best-practices) discusses order and length bias. Benchmark randomizes answer order, hides names and maps scores back to the original answers. Only the judge receives the optional reference. The UI discloses which parts of a long answer reach the judge. **Check both answer orders** repeats the judgment in reverse and averages criterion scores when both evaluations are valid. **Order sensitive** means the preferred answer changed. **Review required** indicates an incomplete judgment. The same judge sees both orders. Use human review for consequential decisions.
- [Evaluating agents](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) distinguishes outcomes from intermediate actions. Compiler counts verified use only with trace evidence. Missing evidence remains unknown. A code change needs a passing test, an artifact or review evidence in addition to any text checks.
- [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) relies on matching prefixes. Token Optimizer displays the shared prefix of two texts. Tool definitions, message structure and provider rules also affect cache hits and prices. Price references come from the [OpenRouter model catalog](https://openrouter.ai/api/v1/models), last checked December 12, 2026. Model selection is per request.

## Measuring workflow selection

Each request had one workflow label and one language label before the rules ran. The eight workflows comprise seven specialties and a general task. We used 64 initial cases and 32 more indirect cases during development. We reran them after adjusting the rules to consider the action and requested output together.

We froze the rules at `7dfdff1` before writing three new English and three new Turkish requests per workflow. We evaluated the earlier version with the same labels. These 48 held-out cases were excluded from tuning.

| Evaluation | Correct workflow | Correct language |
| --- | ---: | ---: |
| Initial 64, first version `f8124e9` | 53/64 | 63/64 |
| 32 challenges before the second revision | 14/32 | 32/32 |
| Development set after tuning | 96/96 | 96/96 |
| Held-out set, first version `f8124e9` | 18/48 | 48/48 |
| Held-out set, frozen version `7dfdff1` | 31/48 | 48/48 |

The frozen version selected the intended workflow on 17 of 24 English requests and 14 of 24 Turkish requests. Of the 17 misses, 13 fell back to the general workflow and four selected a different specialty. For example, a first sentence describing the problem can overshadow a request in the second sentence. Check **Preview workflow** and override **Workflow** or **Output language** as needed. Profile selection leaves permissions unchanged.

```sh
python scripts/evaluate_authoring.py
python scripts/evaluate_authoring.py --holdout
python -m pytest -q tests/test_authoring.py tests/test_optimization_guards.py tests/test_blind_benchmark.py
```

The cases are small, hand-written sets with a single labeler. They measure routing and language detection for the generator. They tell us little about production traffic, skill activation or the quality of a real agent's work. Set aside a new test set if future changes use these published examples. Prices, access and client behavior can change.
