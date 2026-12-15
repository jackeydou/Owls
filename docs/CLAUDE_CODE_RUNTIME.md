# Owlto Claude Code Runtime

## Scope

Owlto can run workers with the user's installed Claude Code CLI next to the
[Codex runtime](CODEX_APP_SERVER.md). Each worker gets its agent when it is
dispatched and never switches afterward. Both runtimes share projects, settings,
and `owlto.db`.

## Entries and ownership

- Host routing: `packages/owlto-sdk/src/core/app/host.ts`.
- Discovery: `packages/owlto-sdk/src/core/claude/discovery.ts`.
- Session orchestration: `packages/owlto-sdk/src/core/claude/service.ts`.
- Event, tool, and permission normalization: `packages/owlto-sdk/src/core/claude/normalize.ts`.

Paths after the first entry are relative to `apps/owlto-client/`.

Claude Code owns its model requests, native tools, context, compaction,
authentication, hooks, MCP servers, and native session storage. Owlto owns
project selection, worker sessions, normalized items, settings, and approval routing.

## Local executable, no bundled fallback

Owlto drives the CLI through the official Agent SDK
(`@anthropic-ai/claude-agent-sdk/core`, pinned to the version paired with the
supported CLI) and always passes `pathToClaudeCodeExecutable`. The SDK's
platform CLI packages are listed in `ignoredOptionalDependencies` in
`pnpm-workspace.yaml`, so no bundled binary exists to fall back to. The SDK is
bundled into the main process because it is ESM-only.

Discovery checks a user-selected executable, then the inherited `PATH`,
`~/.local/bin`, `~/.claude/local`, and Homebrew locations. Launcher symlinks are
kept as found because the CLI's updater replaces their versioned targets.

Connecting runs `claude --version`, then starts the CLI without a prompt to read
the model catalog and account (`initializationResult`). No model request is
sent, but user-level session hooks may run. Sign-in stays in the CLI: users run
`claude` in a terminal and reconnect.

## Task flow

Each turn starts one SDK `query` with streaming input held open until the turn's
result, which is required for permission prompts and interrupt. Options load
`user`, `project`, and `local` settings and the `claude_code` system prompt
preset, matching the CLI. The native `session_id` is saved as the task's thread
ID and passed as `resume` on later turns.

| Owlto permission | Claude Code |
| --- | --- |
| Read only | `default` mode with `Edit`, `NotebookEdit`, `Write` disallowed |
| Approve for me (`workspace-write`) | `auto` when the model reports `supportsAutoMode`, else `acceptEdits` |
| Full access | `bypassPermissions` (`allowDangerouslySkipPermissions`) |

Claude Code has no OS sandbox by default, so read-only relies on removed edit
tools and approval prompts. In auto mode Claude Code's classifier approves
low-risk actions and sends the rest through `canUseTool`, so they still reach
the user as approval cards. Full access skips every approval, like the CLI's
`--dangerously-skip-permissions`.

Every turn passes folders as `additionalDirectories`, so reading files and
running read-only commands there never asks. A workspace task gets every
registered project; a project task gets only its own project and the workspace
folder, which keeps other projects' skills out of its context. Sessions record
their project in `projectPath`. A project checkout that neither holds nor sits
inside the session's `cwd` gets an `Edit(//<path>/**)` deny rule: a worktree
worker reads its project's own checkout but edits only its worktree.
Other commands still ask, except under full access.

Every turn also passes Claude in Chrome as a CLI flag through `extraArgs`:
`--chrome` when Settings → Router & Workers → Claude Code → Claude in Chrome is
on (the default, `settings.agents['claude-code'].chrome`), else `--no-chrome`,
so a user default never turns it on behind the setting. Its tools are ordinary
MCP tools and go through `canUseTool` like any other.

`canUseTool` prompts become approval cards; `AskUserQuestion` becomes a question
card whose answers return as `updatedInput.answers` keyed by question text.
Subagent messages (`parent_tool_use_id`) are not shown in the parent task.

Router worker turns also get an in-process MCP server named `owlto` with one
tool, `report` (`mcp__owlto__report`), through which the worker reports to the
Router. `canUseTool` approves it without a card; it is not listed in
`allowedTools`, because the SDK warns on every query that a bare entry there
shadows the callback.

## Recovery

A turn releases its task at its result, so follow-up messages never race the
previous process's shutdown. App restart marks in-flight tasks interrupted and
expires pending approvals; the next message resumes the native session. Stop
sends an SDK interrupt and aborts the process if the turn does not end.

## Verification

```bash
pnpm --filter owlto-client test:admin
pnpm --filter owlto-client verify:claude
pnpm --filter owlto-client verify:claude --prompt
pnpm --filter owlto-client verify:claude --tools
```

`claude-runtime.test.mjs` (in `test:admin`) drives the service through a
scripted SDK. `verify:claude` uses the
local CLI and account; `--prompt` and `--tools` send small requests in a
temporary directory and check native resume, file changes, and commands.
