# owlto-server

Owlto on a Linux server, for one person: the same core as the Mac app
(`@owlto/sdk`), run headless as a daemon, driven from a CLI and a Web UI.
Your Mac and iPhone keep reaching it over the Owlto relay like any other Mac.

## Run it

Needs Node 22.16 or newer (Owlto's store uses Node's built-in `node:sqlite`, so
there is no native module to build) and the coding agent CLIs you want to use
(`claude`, `codex`, …) on the server's `PATH`.

```sh
pnpm install
pnpm --filter owlto-server build     # dist/owlto.mjs + dist/web
apps/owlto-server/bin/owlto.mjs serve
```

Put `apps/owlto-server/bin` on your `PATH` to type `owlto`. `owlto serve` keeps running in the foreground; run it under systemd or tmux.
Everything else talks to it through `owlto.sock` in the data root
(`~/.owlto` unless you pass `--data-root`).

## Web UI

The Web UI is the Mac app's own renderer, with `window.owlto` going over a
WebSocket instead of Electron IPC. It listens only on loopback and Tailscale
addresses; there is no TLS and no public listener on purpose.

```sh
owlto listen 127.0.0.1:7820 tailscale:7820   # saved in server.json
owlto web link                                # one-time sign-in link, 10 minutes
```

- Over SSH: `ssh -L 7820:127.0.0.1:7820 server`, then open the link locally.
- Over Tailscale: open the link's Tailscale address from any device on the tailnet.

Opening the link sets an HttpOnly session cookie for 30 days. `owlto web sign-out`
ends every session. Where the Mac app shows a native dialog, the server asks the
tab instead: folder pickers browse the server's disk, confirmations use the
browser's dialog, and sign-in links appear as a link to click.

## CLI

```sh
owlto status | stop
owlto agents                         # coding agent state
owlto agents connect claude
owlto github login                   # GitHub device code
owlto relay login && owlto relay on  # reach this server from your Mac and iPhone
owlto pair                           # pairing code for a new device
owlto projects add ~/code/app
owlto new --project <id> "Fix the flaky login test"
owlto threads | read <id> | send <id> "…" | watch
owlto call <method> '<json>'         # any method the Web UI uses
```

## How it fits together

| File | Role |
| --- | --- |
| `src/daemon.ts` | `createOwltoCore` with the server platform, the Web UI and the control socket |
| `src/platform.ts` | What the core needs from the host: paths, secrets, trash, favicons, events |
| `src/rpc-table.ts` | The one method table every caller uses; `HostUi` asks the calling tab or terminal |
| `src/web-server.ts`, `src/web-auth.ts` | Static files, sign-in links, session cookies, WebSockets |
| `src/control.ts`, `src/cli.ts` | The Unix socket and the commands on top of it |
| `src/cipher.ts` | Secrets sealed with AES-256-GCM under `secret.key` (mode 0600) |
| `web/` | The browser entry: WebSocket transport, server pickers, then the renderer |

Not on the server yet: the in-app browser and iOS Simulator panels (Mac
windows), mini apps (need the bundled esbuild), opening files in desktop apps,
and in-app updates.

## Checks

```sh
pnpm --filter owlto-server typecheck
pnpm --filter owlto-server test       # builds, then starts a real daemon
```
