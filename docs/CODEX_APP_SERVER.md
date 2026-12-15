# Owlto Codex App Server Runtime

## Scope

The active application is Codex-first. It uses the user's installed Codex,
a new IPC contract, a new renderer, and a fresh SQLite database. It does not
migrate or adapt Pi sessions, messages, model credentials, or approvals.

The earlier orchestrator RFC is a broader design reference. Its legacy-data
migration proposal does not apply to this implementation.

## Entries and ownership

- Main: `apps/owlto-client/src/main/app/desktop.ts`.
- Native client: `packages/owlto-sdk/src/core/codex/client.ts`.
- Session orchestration: `packages/owlto-sdk/src/core/codex/service.ts`.
- Persistence: `packages/owlto-sdk/src/core/app/store.ts` and `schema.ts`.
- Protocol validation and normalization: `packages/owlto-sdk/src/core/codex/protocol.ts`.
- Shared UI/IPC contracts: `packages/owlto-sdk/src/shared/app.ts`.
- Preload: `src/preload/owlto.ts`.
- Renderer: `src/renderer/src/app/`.

Paths after the first entry are relative to `apps/owlto-client/`.

Codex owns its model requests, native tools, context, authentication, and native
thread storage. Owlto owns project selection, worker sessions, normalized item history,
settings, and live request routing. No Pi events are synthesized.

## Local account connection

Automatic discovery checks the inherited executable search path and common
local installation directories. A user-selected executable takes priority.

The main process starts `codex app-server --listen stdio://`, completes the
initialize/initialized handshake, and calls `account/read` and `model/list`.
Only account type, email, plan, and model metadata reach the renderer.
Authentication files and tokens are not copied or parsed by Owlto.

**Use local Codex sign-in** reconnects the native process and reads the current
native account. Reconnecting is blocked while tasks are active. The optional
ChatGPT login button calls `account/login/start` and opens the official URL;
Codex owns the callback, token storage, and refresh.

While connected to a ChatGPT account, the sidebar reads plan usage through a
short-lived stdio app-server using the connected executable and the same local
configuration. It checks the native account before requesting rate limits.
Concurrent reads share one probe. A 30-second deadline covers the handshake
and both reads. Success, failure, disconnect, and shutdown all release the probe.

If the worker app-server unexpectedly exits after connecting, Owlto interrupts
its active tasks and tries a fresh handshake after 1, 2, 4, 8, and 16 seconds.
A connection that stays ready for a minute resets the retry budget. After the
last failure, Settings offers manual reconnect. Cancel or Disconnect in Settings
and app shutdown cancel both scheduled and in-flight attempts. Recovery only
restores the connection and account catalog. The next user message can resume
a saved thread. Interrupted turns and approvals stay interrupted or unavailable.

Settings and executable choices are persisted through the Codex store and
existing data-root path flow, without runtime environment-variable overrides.

## Task flow

1. Open a trusted project folder.
2. Choose the model, native reasoning effort, and permission mode.
3. Create a local task and submit a message with a unique command ID.
4. Start a native thread or resume the task's saved thread.
5. Start the turn and project native messages, commands, plans, and patches.
6. Display native approvals and questions, then route responses to their
   owning process and request ID.
7. Persist item completion, turn outcome, diff, and token usage.

Native model and reasoning choices come from the live catalog. Reasoning effort
is an opaque native value validated against the selected model, not the old
Pi thinking-level enum.

Router worker threads start with one dynamic tool, `owlto_report`, through which
the worker reports to the Router. Dynamic tools need the experimental API, so the
handshake declares `experimentalApi: true`; Codex stores the tool with the thread,
and `item/tool/call` requests for it are answered by the Router's worker pool.

The initial flow allows one active turn per task. Other tasks can run
independently. Stop records cancellation even if the native turn ID has not
arrived yet.

## Permissions

Read only and workspace access select Codex's corresponding sandbox modes.
Full access selects native danger-full-access. Every mode uses the on-request
approval policy. Approve for me (`workspace-write`) and full access set `approvalsReviewer` to
`auto_review`, so Codex's reviewer agent settles sandbox escalations (network,
paths outside the writable roots) and only the ones it cannot settle reach the
user. Read only keeps `user` as the reviewer so nothing approves its way out of
that sandbox. Native rules can resolve some actions without creating an
approval request.

Owlto does not claim to intercept every native tool or enforce the previous
Pi tool gate. Unknown native control requests are rejected.

Approval responses are not considered resolved until native acknowledgement.
Process disconnect or app restart invalidates live callbacks; old Allow
buttons are never rebound to a new process.

## Persistence and recovery

The database is `owlto.db` under the existing configured data root.
`migrations/` contains its independent forward-only schema.
Existing Pi data is not imported. This change does not erase the user's
native Codex account or native sessions.

Task snapshots and settings survive restart. In-flight work becomes interrupted;
the next message resumes the native thread. A missing native thread produces
an actionable error instead of rebuilding a thread from UI messages.

Command IDs prevent repeated delivery of the same accepted message. A request
timeout reports an unknown result; Owlto does not automatically replay it.
Text updates are batched, while requests and terminal state are saved immediately.

## Verification

```bash
pnpm --filter owlto-client typecheck
pnpm --filter owlto-client test:admin
pnpm --filter owlto-client test:desktop
```

The transport tests (`codex-runtime.test.mjs`) use a process fixture. The
Electron smoke test exercises the real native SQLite binding, migrations,
service, and fixture process: account status, streaming, duplicate delivery,
approvals, interruption, and restart persistence. To check the renderer, drive
the real app with `pnpm debug:app` (see `.agents/skills/owlto-app-debug`).
App errors use stable codes with English and Simplified Chinese UI messages;
native Codex errors retain redacted details.

After building:

```bash
pnpm --filter owlto-client verify:codex
pnpm --filter owlto-client verify:codex --prompt
pnpm --filter owlto-client verify:codex --tools
```

Live tests use the local account. Prompt/tool tests create an isolated temporary
workspace and remove it when finished. Logs report pass/fail and counts, not
tokens or account credentials. Tool verification checks an actual file write
and native command/file-change events.

The packaged app must also be checked for its preload, `migrations` resources,
native database binding, local executable discovery, and the settings/task UI.

## Upstream contract

[Codex App Server](https://developers.openai.com/codex/app-server/) is the
upstream protocol reference. The installed CLI's generated types and live
behavior are used to validate the adapter. A successful build alone does not
prove compatibility with a native CLI version.
