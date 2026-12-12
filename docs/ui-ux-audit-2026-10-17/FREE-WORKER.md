# Free Coding Worker (DeepSeek V4.1 Flash Free via Magpie)

This document describes the **authorized free coding worker** used for the UI/UX
audit follow-up batches. It records exactly how the worker is wired up, what it
is allowed to do, and — importantly — what must **not** be claimed about it.

## What exists

| Artifact | Purpose |
| --- | --- |
| `.codex/agents/deepseek-free-coder.toml` | Project-scoped Codex **custom agent** definition (`name = "deepseek_free_coder"`). |
| `scripts/run-deepseek-free-worker.sh` | CLI runner: takes a task file (+ optional report path) and executes one non-interactive worker run. |
| `.codex-free-worker/` (gitignored) | Default location for run artifacts: report, `--json` event log, stderr log. |

## Custom agents schema: officially supported

Codex supports **standalone custom agent files** in `~/.codex/agents/` (personal) or
`.codex/agents/` (project-scoped). Every standalone file must define:

- `name` — the identifier Codex uses when spawning/referring to the agent.
- `description` — human-facing guidance for when the agent should be used.
- `developer_instructions` — the core behavioral instructions.

Optional model fields: `model`, `model_reasoning_effort`, `model_reasoning_summary`,
`model_verbosity`. `deepseek-free-coder.toml` sets `model` and
`model_reasoning_effort = "high"` and nothing else.

## Provider and permissions are inherited, not overridden

Custom agent files **cannot** override `model_provider`, `approval_policy`,
`sandbox_mode`, `mcp_servers`, or service tier — those are inherited from the
parent session by design. This definition therefore contains **no provider or
permission overrides**; the parent session must already be configured for the
`magpie` provider for the model string to resolve.

## Execution mode: CLI worker, not native agent validation

- This app's **native exposed model list does not include DeepSeek**. The model
  `workbuddy-ai/deepseek-v4.1-flash` is not one of the model IDs the in-app
  agent surface offers, so it cannot run as a native in-app subagent.
- The **actual execution mode is the Codex CLI worker**:
  `scripts/run-deepseek-free-worker.sh` invokes
  `codex exec --ephemeral -C <repo> -m workbuddy-ai/deepseek-v4.1-flash
  -c 'model_provider="magpie"' -c 'model_reasoning_effort="high"'
  -c 'approval_policy="never"' -s danger-full-access --json -o <report> - <task>`.
- **Do not claim native validation.** Results produced this way are CLI-worker
  results. They must not be described as validated by the app's native
  agent/model surface, and no native tool-call or model-availability evidence can
  be inferred from a successful run.

## No global default changes

The runner passes model/provider/effort/approval as per-invocation `-c` overrides
for a single `codex exec` call. It does **not** write `~/.codex/config.toml`, does
not touch `[agents]` defaults (`default_subagent_model`,
`default_subagent_reasoning_effort`), and does not change any global Codex
defaults. The project `.codex/agents/` file only defines an available agent; it
does not select it for anyone.

## Billing is unknown despite the "free" name

`workbuddy-ai/deepseek-v4.1-flash` is used by the "free worker" tooling, but **billing status is
unknown**: we have not verified whether the `magpie` provider charges for it, what
quota applies, or who pays. Do not state or imply that runs are cost-free, and do
not report spend/credit figures.

## Secret handling

The runner sets `umask 077` (artifacts are 0600), redirects the JSON event stream
and stderr into files, and prints only paths and exit status. It never echoes
environment variables, `.env*` contents, tokens, or config files. Task files
should not contain secrets.

## Usage

```bash
# default report location (.codex-free-worker/runs/, gitignored)
scripts/run-deepseek-free-worker.sh docs/tasks/batch-2.md

# explicit report path
scripts/run-deepseek-free-worker.sh docs/tasks/batch-2.md /tmp/batch-2-report.md
```

Exit status is the worker's own exit status, so the caller can gate on it.

## Evidence for this session

- [Official custom-agent documentation](https://learn.chatgpt.com/docs/agent-configuration/subagents) was read on 2026-10-18; it describes project TOML definitions and inherited provider/permissions.
- Local CLI version: `codex-cli 0.162.0-alpha.17.2`.
- Definition passed `tomllib` parsing and runner passed `bash -n`.
- The runner was actually used to start UI batches 2 and 4 with the explicit free-model ID, with no fallback configured.
- The project's definition has not been validated by a native in-app spawn; creating the file does not expand this chat's exposed spawn-model list. A new eligible CLI session may discover the definition, subject to its parent provider and model availability.
