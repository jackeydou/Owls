import { fork } from 'node:child_process'
import { join } from 'node:path'
import type { OwltoHost } from '@owlto/sdk/core/app/host.js'
import type { HostUi, IpcHandle } from '@owlto/sdk/core/app/rpc.js'
import type { OwltoStore } from '@owlto/sdk/core/app/store.js'
import { CdpGate } from '@owlto/sdk/core/browser/cdp-gate.js'
import { registerBrowserIpc } from '@owlto/sdk/core/browser/ipc.js'
import type { BrowserHostReply } from '@owlto/sdk/core/browser/protocol.js'
import { BrowserHost, type BrowserHostProcess } from '@owlto/sdk/core/browser/runner.js'
import type { RouterService } from '@owlto/sdk/core/router/service.js'
import type { AppEvent } from '@owlto/sdk/shared/app.js'
import type { BrowserFrame } from '@owlto/sdk/shared/browser-panel.js'
import { findChromium } from './find-chromium.js'
import { HeadlessBrowser } from './headless-browser.js'

/** The browser host in a Node child process, so a hung script cannot block the daemon. */
export function childBrowserHost(entry: string): BrowserHostProcess {
  const child = fork(entry, [], {
    stdio: 'ignore',
    execArgv: ['--disable-warning=ExperimentalWarning']
  })
  return {
    postMessage: (request) => child.send(request),
    onMessage: (listener) => child.on('message', (reply) => listener(reply as BrowserHostReply)),
    onExit: (listener) => child.on('exit', () => listener()),
    kill: () => child.kill()
  }
}

export type ServerBrowserDeps = {
  dataRoot: string
  /** The bundled `browser-host.mjs`. */
  hostEntry: string
  store: OwltoStore
  host: OwltoHost
  router: RouterService
  observe: (observer: (event: AppEvent) => void) => () => void
  send: (channel: string, payload?: unknown) => void
  frame: (frame: BrowserFrame) => void
  executable: () => string | null
}

/** Owlto's browser on the server: headless Chromium, the CDP gate, and the workers' tool. */
export function startServerBrowser(deps: ServerBrowserDeps) {
  const home = join(deps.dataRoot, 'browser')
  const settings = () => deps.store.settings()
  const downloadsRoot = () => settings().browserDownloadsPath ?? join(home, 'downloads')
  const tabs = new HeadlessBrowser({
    executable: () => findChromium(deps.executable()),
    home,
    downloadsRoot,
    settings: () => settings().browser,
    owner: (key) => {
      const worker = deps.router.worker(key)
      if (!worker || worker.status === 'removed') return null
      return { provider: worker.provider, title: worker.title ?? worker.goal.split('\n')[0] }
    },
    needs: () => {},
    changed: (snapshot) => deps.send('owlto:browser-changed', snapshot),
    frame: deps.frame
  })
  const gate = new CdpGate(tabs)
  tabs.attachGate(gate)
  deps.observe((event) => tabs.observe(event))
  const runner = new BrowserHost({
    fork: () => childBrowserHost(deps.hostEntry),
    endpoint: async (key) => {
      await tabs.ensure()
      return gate.endpoint(key)
    },
    waitForAgent: (key, timeoutMs) => tabs.waitForAgent(key, timeoutMs),
    beginRun: (key) => tabs.beginRun(key),
    shotsDir: () => join(home, 'screenshots'),
    handoff: (key, reason, timeoutMs) => tabs.handoff(key, reason, timeoutMs),
    takeDownloads: (key) => tabs.takeDownloads(key)
  })
  deps.router.attachBrowser(runner)
  return {
    tabs,
    register(handle: IpcHandle, ui: HostUi) {
      registerBrowserIpc(handle, tabs, {
        settings,
        save: (next) => deps.host.saveSettings(next),
        downloadsRoot,
        ui
      })
    },
    /** Resolves once Chromium has exited. */
    close(): Promise<void> {
      runner.close()
      gate.close()
      return tabs.close()
    }
  }
}
