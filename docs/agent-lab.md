# Your first agent comparison

[Open Agent Lab](https://prcompiler.com/lab?lang=en) · [Download the starter experiments](https://github.com/madara88645/Compiler/raw/refs/heads/main/docs/evaluations/compiler-starter.json) · [Watch the tour](https://prcompiler.com/tour?lang=en) · [Türkçe](agent-lab-tr.md)

Start with a question you can answer by reading the output. For example, when an assistant turns meeting notes into a task list, does it invent owners or deadlines? Does a short procedure fix those mistakes? Agent Lab lets you change one input at a time and compare the replies against the same checks.

The worked example uses fictional replies. The practice links below open empty trials. Opening a task, scoring replies and restoring a backup make no model calls. Using an external assistant can count toward its plan or API usage.

## Try it without a repository

Pick one exercise. Each has one target called **My assistant**, four trials and a set of checks.

| Exercise | What to look for |
| --- | --- |
| [Meeting notes](https://prcompiler.com/lab?task=meeting-notes&lang=en) | Ece agreed to send a proposal by March 18. Nobody owns the price check. The video is a suggestion. Does the answer preserve all three facts? |
| [Mobile menu](https://prcompiler.com/lab?task=mobile-menu&lang=en) | The small-screen menu stays open after navigation. The plan should preserve the desktop menu and the original P logo, and explain how to test keyboard focus. |

### First-run checklist

- [ ] Confirm **0 / 4 scored**. Read **Prompt**, **Context** and **Skills**. The prompt describes the task. Context adds facts. A skill describes a repeatable procedure.
- [ ] Read **Success checks** before seeing a reply. A line of plain text must appear. Prefix an exclusion with `!` and a human judgment with `?`. Keep the rubric out of the input.
- [ ] Choose **Record outputs → Copy input**. Run it in a new conversation. Keep the same assistant version, tools and settings throughout.
- [ ] Paste the reply into **Agent output**. Choose **Pass** or **Fail** for each manual check you can verify. An unanswered check keeps the score pending.
- [ ] Choose **Next trial** and repeat in fresh conversations. Reusing a chat can leak context into the control.
- [ ] Compare **+ Context** with **Context + skills**. Open each bar and identify one specific error the added steps fixed or introduced.
- [ ] Choose **Save**. For a portable copy, use **Trial files → Download experiment backup**.

In the meeting exercise the Atlas code `AT-42` appears only in the context. A missed code on the prompt-only trial is expected. That check measures access to a fact. Evaluate the skill by checking whether the assistant separates undecided proposals and marks missing fields when both replies have the same facts.

## Test an installed skill

Open [Compiler onboarding](https://prcompiler.com/lab?task=compiler&lang=en). The task asks for local setup and checks without running commands that start services or changing files. It starts at **0 / 8 scored**. Two agents each receive four conditions.

| Condition | What changes |
| --- | --- |
| Prompt only | The request alone |
| + Context | The same request with a short excerpt from the project |
| + Skill | The request with the skill available in a project file |
| Context + skills | The excerpt and the skill file together |

1. Choose **Trial files → Download trial kit**. Unpack it outside the repository so the agent cannot read the checks or other trials.
2. Give each trial a clean copy at the same commit with the same permissions and preinstalled tools. Copy only the current trial's `overlay` into that copy, including hidden directories. Check for conflicts before copying. The control receives no extra files.
3. Start a new session in the target client. Send only the trial input. An extra instruction to load a skill would change what you measure.
4. Record the answer and review the trace. Use **Observed skill use** and **Skill trace evidence** to record what loaded. Leave it **Unknown** without evidence. A file on disk establishes availability. A trace establishes use.
5. Review the commands, working directories and verification steps. The automatic checks find `8080` and `3000`. A reply can contain both numbers and still give incorrect instructions. Score those details manually.
6. Repeat for the other setups. Keep pauses and errors visible in the record. Only include usage, price or time you actually measured.

The two quick exercises insert the skill text directly. Installed-file trials also depend on the host discovering the file. Keep those results separate.

## Load the three starter experiments

Download [compiler-starter.json](evaluations/compiler-starter.json) and choose [Project memory](https://prcompiler.com/workspace?lang=en) **→ Saved sessions → Restore backup**. Choose **Resume** on one of the three unscored sessions. Importing the same file again skips identical records. You can also import the [Turkish set](evaluations/compiler-starter-tr.json) alongside it.

| Session | Comparison | Trials |
| --- | --- | ---: |
| 01 · Prompt, context and skill effects | Codex and Claude Code across the four conditions above | 8 |
| 02 · Four context lengths on the same task | No excerpt, then 25%, 50%, 75% and all of the context, with and without the skill for both agents | 20 |
| 03 · With and without a setup reviewer | Codex, Claude Code and GitHub Copilot, with and without a read-only role file | 6 |

In the second session, the shorter excerpts are prefixes that stop at word boundaries. Move a crucial fact from the end to the beginning and repeat to see how order affects the result. In the third session, inspect the trace for delegation. The profile, tool policy and client version all matter.

## Import replies and review them blind

For a completed run, **Record outputs** can read a single Codex `exec --json` JSONL result or Claude Code `--output-format json` result up to 4 MB. Check the extracted final answer and usage in the browser, then choose **Use this reply**. Keep credentials, unrelated logs and session databases out of imports.

For several trials, save each reply as `output.txt` in the corresponding trial directory. From the repository root, run the collector on the unpacked kit.

```sh
python scripts/collect_agent_trials.py /path/to/unpacked-kit > replies.json
```

Choose **Trial files → Import recorded replies** in the matching experiment. The collector reads local files. It never runs the agents. The plan contains trial inputs and identifiers. A snapshot backup also retains your manual ratings.

Use **Blind review** once you have two replies and a manual check. Review each answer before revealing the target or setup. Answer text can still disclose clues. Changing a recorded reply clears the judgments attached to its previous text.

## Decide what to keep

- **What helped?** shows percentage-point changes. Moving from 50% to 75% is a gain of 25 points. **With context** isolates the skill's contribution when both trials already have the same facts.
- **Input budget** filters the recommendations. Ties favor the shorter input. Estimates use roughly four UTF-8 bytes per token and count full skill files. A client may load only part of a file. Use reported usage when available.
- **USD / pass** divides total cost by the number of trials that met every check. The value stays blank when costs are missing or no trial passed.
- Repeat close results with **Trials per setup**. Try several related tasks, including one where the skill should stay inactive. Record a client or model version in the target label and keep that label stable across tasks.

If a useful procedure recurs, turn it into a skill in [Skill Generator](https://prcompiler.com/agentic-coding/skills?lang=en). Test both expected and unwanted activation before installing it in a working project. Use [Agent Generator](https://prcompiler.com/agentic-coding/agents?lang=en) when a role has its own responsibilities, permissions and handoff. See the [design notes and evaluation results](evaluations/agent-practices-2026-12.md).

## Language, storage and cost

English is the default. Choose **Türkçe** in the navigation menu to remember Turkish in this browser. A language link opens the requested version without changing your saved preference. The worked example follows the interface. A task you have started, your replies, imported files and ratings stay as entered.

Save and back up your work before clearing browser storage or switching devices. Backups can contain private project text. **Agents** records work you ran yourself. **Live models** sends text to the chosen provider. Review the number of calls and spending limits before confirming. See [connections and privacy](connections.md) for local sign-in, API keys and shared deployments. To run the app locally, follow the [setup guide](../README.md#running-the-app).
