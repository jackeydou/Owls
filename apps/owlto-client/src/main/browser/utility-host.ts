import type { BrowserHostReply } from '@owlto/sdk/core/browser/protocol.js'
import type { BrowserHostProcess } from '@owlto/sdk/core/browser/runner.js'
import { utilityProcess } from 'electron'

/** The browser host in an Electron utility process, so a hung script cannot block main. */
export function utilityBrowserHost(entry: string): BrowserHostProcess {
  const child = utilityProcess.fork(entry, [], { serviceName: 'Owlto Browser', stdio: 'ignore' })
  return {
    postMessage: (request) => child.postMessage(request),
    onMessage: (listener) => child.on('message', (reply: BrowserHostReply) => listener(reply)),
    onExit: (listener) => child.on('exit', () => listener()),
    kill: () => child.kill()
  }
}
