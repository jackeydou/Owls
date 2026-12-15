import { AsyncLocalStorage } from 'node:async_hooks'
import { homedir } from 'node:os'
import type { UiRequest } from '@owlto/sdk/client/wire.js'
import { OwltoError } from '@owlto/sdk/core/app/errors.js'
import { type HostUi, type IpcHandle, rpcReply } from '@owlto/sdk/core/app/rpc.js'
import type { Reply } from '@owlto/sdk/shared/app.js'

/** Who made the current call: a Web UI tab can answer questions, the CLI cannot. */
export type Caller = {
  kind: 'web' | 'cli'
  /** Asks the caller's tab and waits for the answer; absent for the CLI. */
  ask?: (request: UiRequest) => Promise<unknown>
}

/**
 * The unified method table: every core method by name, the same names the Electron app
 * registers on `ipcMain`. The Web UI's sockets and the CLI's control socket both call it.
 */
export class RpcTable {
  private readonly methods = new Map<string, (input: unknown) => unknown>()
  private readonly callers = new AsyncLocalStorage<Caller>()

  readonly handle: IpcHandle = (channel, action) => {
    if (this.methods.has(channel)) throw new Error(`${channel} is registered twice.`)
    this.methods.set(channel, action)
  }

  has(method: string): boolean {
    return this.methods.has(method)
  }

  names(): string[] {
    return [...this.methods.keys()].sort()
  }

  call(caller: Caller, method: string, input: unknown): Promise<Reply<unknown>> {
    const action = this.methods.get(method)
    if (!action) {
      return Promise.resolve({
        ok: false,
        error: { code: 'invalid_request', message: `This server has no ${method} method.` }
      })
    }
    return this.callers.run(caller, () => rpcReply(action, input))
  }

  /** The caller of the method running now, if any. */
  caller(): Caller | null {
    return this.callers.getStore() ?? null
  }

  /**
   * The host UI for server methods: questions go to the tab that made the call. Without a
   * tab (the CLI), confirmations pass, since the person typed the command, and pickers
   * have nothing to show.
   */
  ui(): HostUi {
    const ask = async <T>(request: UiRequest, fallback: T): Promise<T> => {
      const caller = this.caller()
      return caller?.ask ? ((await caller.ask(request)) as T) : fallback
    }
    const unavailable = () => {
      throw new OwltoError('request_unavailable', 'A server cannot open files on your computer.')
    }
    return {
      confirm: (request) => ask({ kind: 'confirm', request }, true),
      pickFolder: (defaultPath) => ask({ kind: 'pick-folder', defaultPath }, null),
      pickFile: (defaultPath) => ask({ kind: 'pick-file', defaultPath }, null),
      saveText: (defaultName, _filter, text) =>
        ask({ kind: 'save-text', defaultName, text }, false),
      openPath: async () => unavailable(),
      revealPath: () => {},
      openExternal: async (url) => {
        await ask({ kind: 'open-url', url }, null)
      },
      homeFolder: () => homedir()
    }
  }
}
