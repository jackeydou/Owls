# owlto-server

Owlto on a Linux server, for one person: the same core as the Mac app
(`@owlto/sdk`), run headless as a daemon, driven from a CLI and a Web UI.
Your Mac and iPhone keep reaching it over the Owlto relay like any other Mac.

## Run it

Needs Node 22.16 or newer (Owlto's store uses Node's built-in `node:sqlite`, so
there is no native module to build) and the coding agent CLIs you want to use
(`claude`, `codex`, …) on the server's `PATH`.

From a release (each GitHub Release carries `owlto-server-<version>-linux-x64.tar.gz`
and `-linux-arm64.tar.gz`; stable ones also under fixed names):

```sh
curl -L https://github.com/jackeydou/Owls/releases/latest/download/owlto-server-linux-x64.tar.gz | tar -xz
owlto-server/bin/owlto.mjs serve
```

From source:

```sh
pnpm install
pnpm --filter owlto-server build     # dist/owlto.mjs + dist/web
apps/owlto-server/bin/owlto.mjs serve
pnpm --filter owlto-server package   # release/owlto-server-<version>-linux-<arch>.tar.gz
```

Put the `bin` folder on your `PATH` to type `owlto`. `owlto serve` keeps running in the foreground; run it under systemd or tmux.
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
owlto relay server owlto-relay.you.workers.dev  # or use a relay you deployed (packages/owlto-relay/SELF_HOSTING.md)
owlto pair                           # pairing code for a new device
owlto projects add ~/code/app
owlto new --project <id> "Fix the flaky login test"
owlto threads | read <id> | send <id> "…" | watch
owlto call <method> '<json>'         # any method the Web UI uses
```

### Single-thread mode

With single-thread mode on (Settings → Features in the Web UI, or `owlto mode
single`), the server keeps one conversation: a message router puts each message
in the right thread, starts a new one, or asks which one you mean. The Web UI
shows the merged conversation, as on the Mac.

```sh
owlto mode single | threads          # show or set the mode
owlto say "Fix the login bug"        # prints the thread it went to, or the router's question
owlto say 2                          # answer the router's question with its second choice
owlto conversation [--threads <n>]   # the latest threads in time order, ~~~ at each switch
```

In single-thread mode `owlto new` without `--project` works like `owlto say`.
The router's notes (MEMORY.md, daily summaries, routing log) are in
`<data root>/inbox-router/`.

## Browser

Workers get the same `browser` tool as on the Mac, backed by headless Chromium.
Its profile lives in `~/.owlto/browser/profile`, so sign-ins survive restarts.
Owlto uses the first Chromium it finds: `browser.executable` in `server.json`,
then `chromium`, `chromium-browser` or `google-chrome` on `PATH`, then
Playwright's download in `~/.cache/ms-playwright`.

```sh
owlto browser                        # which Chromium Owlto uses
owlto browser install --with-deps    # download one through Playwright
```

The Web UI's Browser panel streams the page (CDP screencast) at the panel's
size. Take over, click and type there to sign in or finish a hand-off; Chromium
talks to Owlto over a pipe, never a debugging port.

## How it fits together

| File | Role |
| --- | --- |
| `src/daemon.ts` | `createOwltoCore` with the server platform, the Web UI and the control socket |
| `src/platform.ts` | What the core needs from the host: paths, secrets, trash, favicons, events |
| `src/rpc-table.ts` | The one method table every caller uses; `HostUi` asks the calling tab or terminal |
| `src/web-server.ts`, `src/web-auth.ts` | Static files, sign-in links, session cookies, WebSockets |
| `src/control.ts`, `src/cli.ts` | The Unix socket and the commands on top of it |
| `src/cipher.ts` | Secrets sealed with AES-256-GCM under `secret.key` (mode 0600) |
| `src/browser/` | Headless Chromium over `--remote-debugging-pipe`, behind the SDK's CDP gate |
| `web/` | The browser entry: WebSocket transport, server pickers, then the renderer |

Mac-only by design, not planned for the server: the iOS Simulator panel and
mini apps. Also absent: opening files in desktop apps and
in-app updates.

## Checks

```sh
pnpm --filter owlto-server typecheck
pnpm --filter owlto-server test       # builds, starts a real daemon and Chromium
```
