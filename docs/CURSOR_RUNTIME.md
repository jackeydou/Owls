# Owlto Cursor Runtime

## Scope

Owlto can run workers with the user's installed Grok Build CLI (the Cursor CLI
before Cursor became Grok Build on 2026-11-30; ids and code still say `cursor`) next to the
[Codex runtime](CODEX_APP_SERVER.md) and the
[Claude Code runtime](CLAUDE_CODE_RUNTIME.md). Cursor runs workers, and it can
also be the Router engine (see [ACP Router engine](#acp-router-engine)).

## Entries and ownership

- Host routing: `packages/owlto-sdk/src/core/app/host.ts` (one `AgentRuntime` per
  provider, `packages/owlto-sdk/src/core/app/agent-runtime.ts`).
- Cursor's agent definition (discovery names, connection probe, launch
  arguments, modes, and its `cursor/*` extension methods): `packages/owlto-sdk/src/core/cursor/agent.ts`.
- Account, model, question, and plan parsing: `packages/owlto-sdk/src/core/cursor/normalize.ts`.
- The shared ACP runtime, also used by [Antigravity](ANTIGRAVITY_RUNTIME.md):
  discovery `packages/owlto-sdk/src/core/acp/discovery.ts`, transport `packages/owlto-sdk/src/core/acp/connection.ts`,
  session orchestration `packages/owlto-sdk/src/core/acp/service.ts` (`AcpAgentService`), and update,
  tool, and approval normalization `packages/owlto-sdk/src/core/acp/normalize.ts`.

Paths after the first entry are relative to `apps/owlto-client/`.

Cursor owns its model requests, native tools, context, authentication, MCP
servers (`.cursor/mcp.json`), and native chat storage. Owlto owns project
selection, worker sessions, normalized items, settings, and approval routing.

## Local executable

Discovery checks a user-selected executable, then `~/.local/bin`, the inherited
`PATH`, and Homebrew locations, trying `cursor-agent`, then the generic `agent`,
then `grok` in each folder. Grok Build's installer links all three in
`~/.local/bin` (`cursor-agent` only where the name is free); `grok` is last
because the legacy Grok CLI 1.x used it too. Launcher links are kept as found because the installer's
updater replaces their versioned targets.

Connecting runs `--version`, `status --format json` (plain `status` as a
fallback), and `models` for the model catalog. Older CLIs print `id - Name` lines;
Grok Build 2.x prints bulleted ids without names (`- grok-4.6`,
`* grok-4.7 (default)`), which Owlto shows by ID. Other lines are skipped, so an
unexpected catalog format leaves only the CLI default to pick.
Sign-in stays in the CLI: users run `agent login` and reconnect. Owlto
never stores a Cursor API key.

## Task flow

Each turn starts its own `agent [--model <id>] acp` process in the session's
folder. Cursor staff recommend `--model` over ACP model switching, which has
been unreliable. The turn then sends:

1. `initialize` with no file system or terminal capabilities, so Cursor runs its
   own tools.
2. `authenticate` with `cursor_login` when the agent offers it.
3. `session/load` with the saved chat ID, or `session/new`. Updates replayed
   while a session loads are ignored. A chat Cursor no longer has starts over.
4. `session/set_mode` when the session is not already in the mode below.
5. `session/prompt`, which resolves with the stop reason when the turn ends.

The process is stopped when the turn ends. ACP cannot add a message to a running
turn, so the Router's follow-ups queue for the next turn.

| Owlto permission | Cursor |
| --- | --- |
| Read only | `ask` mode; edit approvals are refused outright |
| `workspace-write` (not offered in Settings; only when the Router asks for it or caps a worker at it) | `agent` mode; reads and edits inside the task folder are approved, everything else asks |
| Full access | `agent` mode; every approval is granted once |

Settings offers Cursor only Read only and Full access, its native `ask` and
`agent` modes: Cursor's own Auto-review classifier does not run over ACP, so
there is no reviewer behind an "Approve for me" level. A saved Cursor setting of
`workspace-write` loads as Full access.

`session/request_permission` either answers from the policy above or becomes an
approval card. `cursor/ask_question` becomes a question card; answers map back to
option IDs, and typed text that matches no option is sent as the reason for
skipping. `cursor/create_plan` becomes an approval card. `cursor/update_todos`
and `plan` updates become the turn's plan item. Unknown agent requests are
answered with JSON-RPC "method not found".

## Worker reports

Workers report through the Owlto `report` MCP tool. When the agent advertises
`agentCapabilities.mcpCapabilities.http`, `session/new` and `session/load` pass
one HTTP MCP server named `owlto`: a Streamable HTTP endpoint that Owlto serves on
127.0.0.1 with an unguessable per-session path (`WorkerReportServer`). Cursor
builds since mid-2026 accept editor-provided servers without the file-based MCP
approval step; older builds may ignore them, which falls back as below.

ACP has no output schema. Without the HTTP capability, worker turns prepend the
worker instructions and the report JSON Schema to the prompt (or send them as
`systemPrompt` when the agent advertises that capability). Whenever the tool was
not called, `parseReport` accepts a trailing JSON object, fenced or not, in the
final assistant message.

## Stopping

Stopping sends `session/cancel`, answers pending approvals as cancelled, and
stops the process if the turn has not ended 15 seconds later.

## Tests and limits

`tests/admin/cursor-runtime.test.mjs` drives `AcpAgentService` with `cursorAgent` against
`tests/fixtures/cursor/mock-cursor-agent.cjs`, a scripted ACP agent. The mock
follows the ACP schema and Cursor's documented extension methods. The bulleted
`models` format in the tests was captured from a signed-in Grok Build 2.0.25; the
`id - Name` format and the `status` output are best guesses.

## ACP Router engine

Cursor and Antigravity can run the Router (`packages/owlto-sdk/src/core/router/engines/acp.ts`,
`AcpRouterEngine`). Each thread picks its Router agent and model when it is
created (the bar pinned to the bottom of the thread) and keeps them for life. ACP cannot take in-process tools, so the Router tools are
served by a loopback Streamable HTTP MCP server (`packages/owlto-sdk/src/core/router/tool-server.ts`
on top of `packages/owlto-sdk/src/core/router/loopback-mcp.ts`, the same server the worker
`report` tool uses), one unguessable path per Router thread, handed to the agent
in `session/new` / `session/load` as the `owlto` MCP server. An agent that does
not advertise `mcpCapabilities.http` cannot run the Router; the batch fails
with a message that says so.

- Each batch starts the agent's ACP server, loads the Router's session (or
  starts one), sends one prompt, and stops the process, as worker turns do.
  ACP cannot add a message to a running turn, so messages sent meanwhile queue
  for the next batch.
- The Router instructions go in ACP's `systemPrompt` when the agent offers it,
  otherwise at the top of a new session's first prompt. The session is tied to
  the instructions and `ROUTER_PROMPT_VERSION`, like a Codex thread; when they
  change, or the agent lost the session, a new session starts and the batch
  opens with the current worker summary, projects, channel instructions, and
  memory. A session that goes on gets none of them again unless the projects or
  channel instructions changed.
- A new session counts only once it took its first prompt: the turn ended other
  than by `refusal` (ACP leaves a refused prompt out of the history), or it broke
  off after the agent had started to work. Otherwise the next batch starts over
  with the whole context.
- Isolation is weaker than Claude Code's: ACP has no way to turn the agent's
  own tools off. Owlto approves only permission requests for Router tools and
  refuses every other one (edits, commands); a tool call is matched to a Router
  tool by a whole tool name in its title.
- The session runs in the agent's default mode (`agent` for Cursor, `default`
  for Antigravity), not a read-only mode, so MCP tools stay available.
- Verified with Antigravity CLI 1.6.5: it advertises HTTP MCP servers over ACP,
  goes on with a loaded session, and answers `session/load` for an unknown
  session with an error.
- Not yet verified: whether the real Cursor CLI advertises HTTP MCP servers over
  ACP, and how either CLI titles MCP tool calls.

## Update reminder

The latest version comes from Grok Build's stable feed,
`https://x.ai/cli/unified/latest`, with the installer's Google Cloud Storage
bucket as the fallback. It holds a bare version such as `2.0.25`, which
compares with the `grok 2.0.25 (<commit>)` text from `--version`. A CLI still
on the old Cursor channel reports a date version (`2026.12.14-<commit>`), which
never reads as older than 2.x, so it gets no reminder. Moving to Grok Build is
`cursor-agent update --channel grok`.
