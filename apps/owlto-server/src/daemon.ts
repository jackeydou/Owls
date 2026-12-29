import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createOwltoCore } from '@owlto/sdk/core/app/compose.js'
import { adoptLoginShellPath } from '@owlto/sdk/core/app/shell-path.js'
import type { UpdateSnapshot } from '@owlto/sdk/shared/updates.js'
import { startServerBrowser } from './browser/setup.js'
import { readConfig } from './config.js'
import {
  type ControlConnection,
  type ControlOp,
  listenControl,
  type ServerStatus
} from './control.js'
import { addressUrl, resolveListen } from './listen.js'
import { controlSocketPath } from './paths.js'
import { serverPlatform } from './platform.js'
import { RpcTable } from './rpc-table.js'
import { registerServerMethods } from './server-methods.js'
import { ownInstallRoot } from './update.js'
import { SERVER_VERSION } from './version.js'
import { WebAuth } from './web-auth.js'
import { WebServer } from './web-server.js'

/** Next to the bundled `owlto.mjs`: `dist/migrations` and `dist/web`. */
const distFolder = dirname(fileURLToPath(import.meta.url))

export type ServeOptions = {
  dataRoot: string
  /** Overrides `server.json` for this launch. */
  listen: string[] | null
}

/** Runs Owlto headless: the core, the Web UI and the CLI's control socket. */
export async function serve(options: ServeOptions): Promise<void> {
  const { dataRoot } = options
  const table = new RpcTable()
  const watchers = new Set<ControlConnection>()
  let web: WebServer | null = null
  const send = (channel: string, payload?: unknown) => {
    web?.broadcast(channel, payload)
    for (const watcher of watchers) watcher.send({ t: 'event', channel, payload })
  }
  const platform = serverPlatform({
    dataRoot,
    migrationsFolder: join(distFolder, 'migrations'),
    workflowRunner: join(distFolder, 'workflow-runner.mjs'),
    appVersion: SERVER_VERSION,
    send,
    openUrl: async (url) => {
      const caller = table.caller()
      if (caller?.ask) {
        await caller.ask({ kind: 'open-url', url })
        return
      }
      console.log(`[owlto] open this link to continue: ${url}`)
      send('owlto:open-url', url)
    }
  })
  const core = createOwltoCore(platform)
  const updates = {
    snapshot: (): UpdateSnapshot => ({
      currentVersion: SERVER_VERSION,
      channel: core.store.settings().updateChannel ?? 'stable',
      state: { status: 'unsupported', reason: 'platform' }
    }),
    check: () => updates.snapshot(),
    install: () => {},
    channelChanged: () => {}
  }
  core.registerRpc(table.handle, {
    ui: table.ui(),
    updates,
    analytics: core.analytics,
    settingsSaved: () => {}
  })
  registerServerMethods(table.handle, core.host)
  const config = readConfig(dataRoot)
  const browser = startServerBrowser({
    dataRoot,
    hostEntry: join(distFolder, 'browser-host.mjs'),
    store: core.store,
    host: core.host,
    router: core.router,
    observe: (observer) => core.observe(observer),
    send,
    // Frames are for the Web UI's panel only, not the CLI's `watch`.
    frame: (frame) => web?.broadcast('owlto:browser-frame', frame),
    executable: () => config.browser.executable
  })
  browser.register(table.handle, table.ui())
  table.handle('server-methods', () => table.names())

  const addresses = await resolveListen(options.listen ?? config.listen)
  const auth = new WebAuth(dataRoot)
  web = new WebServer({
    table,
    auth,
    webRoot: join(distFolder, 'web'),
    // With no tab left to show them, frames stop.
    empty: () => void browser.tabs.watch(null)
  })
  await web.listen(addresses)
  const urls = addresses.map(addressUrl)

  let stopping = false
  const stop = async (then: 'exit' | 'restart' = 'exit') => {
    if (stopping) return
    stopping = true
    control.close()
    web?.close()
    const browserClosed = browser.close()
    core.close()
    await browserClosed
    await core.flushAnalytics()
    if (then === 'restart') restartInPlace()
    process.exit(0)
  }
  const status = (): ServerStatus => ({
    version: SERVER_VERSION,
    dataRoot,
    pid: process.pid,
    urls,
    webClients: web?.clientCount() ?? 0,
    installRoot: ownInstallRoot()
  })
  const handle = async (request: ControlOp, connection: ControlConnection) => {
    switch (request.op) {
      case 'call':
        return table.call(
          { kind: 'cli', ask: (ui) => connection.ask(ui) },
          request.method,
          request.input
        )
      case 'status':
        return { ok: true as const, value: status() }
      case 'web-link': {
        const token = auth.mintLink()
        return { ok: true as const, value: urls.map((url) => `${url}/login?token=${token}`) }
      }
      case 'web-sign-out':
        return { ok: true as const, value: auth.revokeAll() }
      case 'watch':
        connection.watching = true
        watchers.add(connection)
        connection.socket.on('close', () => watchers.delete(connection))
        return { ok: true as const, value: null }
      case 'stop':
        setTimeout(() => void stop(), 50)
        return { ok: true as const, value: null }
      case 'restart':
        if (!process.execve)
          return {
            ok: false as const,
            error: { code: 'native_error' as const, message: 'This Node cannot restart in place.' }
          }
        setTimeout(() => void stop('restart'), 50)
        return { ok: true as const, value: null }
      default:
        return { ok: false as const, error: { code: 'invalid_request' as const, message: '' } }
    }
  }
  const control = await listenControl(controlSocketPath(dataRoot), handle)
  process.once('SIGINT', () => void stop())
  process.once('SIGTERM', () => void stop())

  const { recovered } = core.start(adoptLoginShellPath())
  await recovered
  console.log(`[owlto] Owlto ${SERVER_VERSION} is running. Data: ${dataRoot}`)
  for (const url of urls) console.log(`[owlto] Web UI: ${url} (run \`owlto web link\` to sign in)`)
}

/**
 * Runs the same `owlto … serve` command again in this process, so a terminal, tmux pane or
 * systemd unit keeps the server under the same pid. After `owlto update` the command's path
 * names the new release folder.
 */
function restartInPlace(): void {
  const [, script, ...args] = process.argv
  if (!process.execve || !script) return
  console.log(`[owlto] restarting: ${script}`)
  process.execve(process.execPath, [process.execPath, ...process.execArgv, script, ...args])
}
