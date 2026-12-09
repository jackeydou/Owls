import { z } from 'zod'
import type { MiniappCapability } from '../../shared/miniapps.js'
import { MINIAPP_PROMPT_LIMIT, type MiniappAi } from './ai.js'
import { MINIAPP_KEY_LIMIT, type MiniappStore } from './store.js'

/** Asks the user, in the app's own window, whether the app may use a capability. */
export type MiniappAsker = (capability: MiniappCapability) => Promise<boolean>

const key = z.string().min(1).max(MINIAPP_KEY_LIMIT)
const prompt = z.string().min(1).max(MINIAPP_PROMPT_LIMIT)
const system = z.string().max(MINIAPP_PROMPT_LIMIT).nullish()

/** Every method a mini app may call through `@owlto/app`, with its arguments. */
const methods = {
  'storage.get': z.object({ key }),
  'storage.set': z.object({ key, value: z.unknown() }),
  'storage.delete': z.object({ key }),
  'storage.keys': z.object({}),
  'ai.complete': z.object({ prompt, system }),
  'ai.json': z.object({ prompt, schema: z.record(z.string(), z.unknown()), system })
} as const
type Method = keyof typeof methods

/**
 * Answers mini app calls. Storage needs no permission: each app sees only its own keys.
 * AI asks the user the first time; an allowed app stays allowed, and a declined one is not
 * asked again until Owlto restarts.
 */
export class MiniappBridge {
  private readonly declined = new Set<string>()
  private readonly asking = new Map<string, Promise<boolean>>()

  constructor(
    private readonly store: MiniappStore,
    private readonly ai: MiniappAi
  ) {}

  async call(appId: string, method: string, args: unknown, ask: MiniappAsker): Promise<unknown> {
    if (!Object.hasOwn(methods, method)) throw new Error(`Owlto has no method "${method}".`)
    const name = method as Method
    const parsed = methods[name].safeParse(args ?? {})
    if (!parsed.success)
      throw new Error(`Invalid arguments for ${method}: ${parsed.error.issues[0]?.message ?? ''}`)
    const input = parsed.data
    switch (name) {
      case 'storage.get':
        return this.store.get(appId, (input as { key: string }).key)
      case 'storage.set': {
        const { key, value } = input as { key: string; value: unknown }
        this.store.set(appId, key, value)
        return null
      }
      case 'storage.delete':
        this.store.delete(appId, (input as { key: string }).key)
        return null
      case 'storage.keys':
        return this.store.keys(appId)
      case 'ai.complete': {
        const { prompt, system } = input as z.infer<(typeof methods)['ai.complete']>
        await this.allow(appId, 'ai', ask)
        return this.ai.complete(appId, prompt, system ?? null)
      }
      case 'ai.json': {
        const { prompt, schema, system } = input as z.infer<(typeof methods)['ai.json']>
        await this.allow(appId, 'ai', ask)
        return this.ai.json(appId, prompt, schema, system ?? null)
      }
    }
  }

  /** Resolves once the app may use `capability`; throws when the user declines. */
  private async allow(
    appId: string,
    capability: MiniappCapability,
    ask: MiniappAsker
  ): Promise<void> {
    if (this.store.granted(appId, capability)) return
    const id = `${appId}\n${capability}`
    if (this.declined.has(id)) throw new Error('The user did not allow this app to use AI.')
    // Calls made while the question is up share its answer.
    let asking = this.asking.get(id)
    if (!asking) {
      asking = ask(capability).finally(() => this.asking.delete(id))
      this.asking.set(id, asking)
    }
    if (await asking) {
      this.store.grant(appId, capability)
      return
    }
    this.declined.add(id)
    throw new Error('The user did not allow this app to use AI.')
  }
}
