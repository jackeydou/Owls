# @owlto/sdk

Owlto's platform-free core. Every Owlto host builds on it: the Electron app
(`apps/owlto-client`) and the headless Linux server (`apps/owlto-server`). Both
start it with `createOwltoCore(platform)` (`src/core/app/compose.ts`) and
register the same method table (`registerRpc`).

## What is here

| Folder | Contents |
| --- | --- |
| `src/shared/` | Types, zod schemas and pure helpers shared by every process, including the renderer |
| `src/core/app/` | `OwltoHost`, the SQLite store and schema, attachments, profile, projects, file previews |
| `src/core/router/` | Router threads, engines, workers, worktrees, Router and worker tools |
| `src/core/{claude,codex,cursor,antigravity,acp}/` | Coding agent connections |
| `src/core/remote/` | Remote Router: pairing, direct and relay transports, peers |
| `src/core/{memory,cards,automations,github,usage,sync,analytics,app-store}/` | The other services |
| `src/core/miniapps/`, `src/core/browser/`, `src/core/simulator/` | The platform-free halves of those features; windows, processes and native bindings stay in the host |
| `src/core/workflows/` | Durable workflows in a host: the engine from `@owlto/workflows`, its own database under the data root, and the agent tools ([docs/WORKFLOWS.md](../../docs/WORKFLOWS.md)) |
| `src/client/` | `createOwltoApi(transport)`, the renderer's `window.owlto` over any transport, and the Web UI's wire format |
| `migrations/` | Drizzle migrations for `owlto.db` (`pnpm --filter @owlto/sdk db:generate`) |

## Worker completion times

`RouterWorker.completedAt?: string` is the UTC ISO timestamp of the most recent
`done` report, failure, or stop. A new turn retains the timestamp until it ends.
For successful work, check for a `done` report and exclude failed, stopped, and
removed workers. A failed retry can retain a previous successful report.
Older hosts can omit the field.

On first load, the Router fills missing timestamps from the latest matching
inbox event, falling back to `updatedAt` and then `createdAt`. It saves the
field in the worker JSON and logs the change without moving the worker in
update order.

## Sessions load on demand

A worker's conversation (`items` and `diff`) is nearly all of its session's size, so
only what is in use is in memory:

- At startup `OwltoStore.sessionHeads` reads every session without its conversation
  (`SessionHead`). `SessionShelf` holds those heads for a runtime, and a whole
  `Session` only while its turn runs or has unsaved changes.
- `snapshot()` carries active sessions whole and the others as heads; narrow with
  `isFullSession`. Use `OwltoHost.session(id)` (`window.owlto.session`) for one whole
  session, and never read `items` from a snapshot.
- `session` events always carry the whole session. The window keeps it for active
  sessions and the few opened last (`renderer/src/app/session-entries.ts`).
- Paired devices ask for `lightSnapshot` and `session`. The older `snapshot` method
  still sends everything, for the phone app and older Macs.

## Rules

- Never import `electron` (or `@electron-toolkit/*`) here, not even as a type.
  `pnpm --filter @owlto/sdk typecheck` has no Electron types, so it fails when
  one slips in. Hosts pass platform features in as small adapters, as
  `SecretCipher`, `MiniappResources` and `IpcHandle` already do.
- The package ships TypeScript source. Hosts compile it into their own bundles
  through the `@owlto/sdk` alias (see `apps/owlto-client/electron.vite.config.ts`
  and the `paths` in its `tsconfig.*.json`), so its runtime dependencies are
  also declared by each host that externalizes them.
- Import it as `@owlto/sdk/shared/<file>` or `@owlto/sdk/core/<folder>/<file>.js`.
