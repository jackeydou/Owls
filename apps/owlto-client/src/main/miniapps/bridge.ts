import {
  MINIAPP_IMAGE_BYTES,
  MINIAPP_IMAGE_COUNT,
  MINIAPP_PROMPT_LIMIT,
  type MiniappAi,
  miniappImage
} from '@owlto/sdk/core/miniapps/ai.js'
import { MINIAPP_KEY_LIMIT, type MiniappStore } from '@owlto/sdk/core/miniapps/store.js'
import type { MiniappCapability, MiniappPermission } from '@owlto/sdk/shared/miniapps.js'
import type { BrowserWindow } from 'electron'
import { z } from 'zod'
import { MINIAPP_TEXT_LIMIT, type MiniappSystem } from './system.js'

/** Asks the user, in the app's own window, whether the app may use a capability. */
export type MiniappAsker = (capability: MiniappCapability) => Promise<boolean>

/** The system calls the bridge makes; `MiniappSystem` in the app, a fake in tests. */
export type MiniappSystemCalls = Pick<
  MiniappSystem,
  'source' | 'selection' | 'insertText' | 'captureScreen'
>

/** Where a call came from, for calls that act on it. */
export type MiniappCallOptions = {
  /** Streams `ai.complete`'s answer to the framing page as it is written. */
  onText?: (text: string) => void
  /** The window or panel that called, left out of screen captures. */
  window?: BrowserWindow | null
  /** Hides the calling panel; does nothing for a window. */
  hidePanel?: () => void
}

/** What a declined capability's error says the app may not do. */
const DECLINED: Record<MiniappCapability, string> = {
  ai: 'use AI',
  selection: 'read the selected text',
  insert: 'write into other apps',
  screen: 'capture the screen'
}

const key = z.string().min(1).max(MINIAPP_KEY_LIMIT)
const prompt = z.string().min(1).max(MINIAPP_PROMPT_LIMIT)
const system = z.string().max(MINIAPP_PROMPT_LIMIT).nullish()
// base64 makes an image about a third larger; the decoded size is checked again.
const images = z
  .array(z.string().max(Math.ceil((MINIAPP_IMAGE_BYTES * 4) / 3) + 100))
  .max(MINIAPP_IMAGE_COUNT)
  .nullish()

/** Every method a mini app may call through `@owlto/app`, with its arguments. */
const methods = {
  'storage.get': z.object({ key }),
  'storage.set': z.object({ key, value: z.unknown() }),
  'storage.delete': z.object({ key }),
  'storage.keys': z.object({}),
  'ai.complete': z.object({ prompt, system, images }),
  'ai.json': z.object({ prompt, schema: z.record(z.string(), z.unknown()), system, images }),
  'system.frontmostApp': z.object({}),
  'system.selection': z.object({}),
  'system.insertText': z.object({ text: z.string().min(1).max(MINIAPP_TEXT_LIMIT) }),
  'system.captureScreen': z.object({})
} as const
type Method = keyof typeof methods

/**
 * Answers mini app calls. Storage needs no permission: each app sees only its own keys, and
 * `system.frontmostApp` only names the app the user was in. AI and the other system calls
 * need their permission in the app's manifest, and ask the user the first time; an allowed
 * app stays allowed until the user takes it back in the app's settings, and a declined one is
 * not asked again until Owlto restarts.
 */
export class MiniappBridge {
  private readonly declined = new Set<string>()
  private readonly asking = new Map<string, Promise<boolean>>()

  constructor(
    private readonly store: MiniappStore,
    private readonly ai: MiniappAi,
    /** What the app declares in `owlto.app.json`; empty when it does not parse. */
    private readonly permissions: (appId: string) => MiniappPermission[],
    private readonly system: MiniappSystemCalls
  ) {}

  /** One call, from the app's window or panel described by `options`. */
  async call(
    appId: string,
    method: string,
    args: unknown,
    ask: MiniappAsker,
    options: MiniappCallOptions = {}
  ): Promise<unknown> {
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
        const { prompt, system, images } = input as z.infer<(typeof methods)['ai.complete']>
        const request = this.aiRequest(appId, prompt, system, images)
        await this.allow(appId, 'ai', ask)
        return this.ai.complete({ ...request, onText: options.onText })
      }
      case 'ai.json': {
        const { prompt, schema, system, images } = input as z.infer<(typeof methods)['ai.json']>
        const request = this.aiRequest(appId, prompt, system, images)
        await this.allow(appId, 'ai', ask)
        return this.ai.json({ ...request, schema })
      }
      case 'system.frontmostApp':
        return this.system.source(appId)
      case 'system.selection':
        this.declared(appId, 'selection')
        await this.allow(appId, 'selection', ask)
        return this.system.selection(appId)
      case 'system.insertText':
        this.declared(appId, 'insert')
        await this.allow(appId, 'insert', ask)
        await this.system.insertText(
          appId,
          (input as { text: string }).text,
          options.hidePanel ?? (() => {})
        )
        return null
      case 'system.captureScreen':
        this.declared(appId, 'screen')
        await this.allow(appId, 'screen', ask)
        return this.system.captureScreen(options.window ?? null)
    }
  }

  /** Lets the app ask again for `capability`, such as after the user took it back. */
  forgetDecline(appId: string, capability: MiniappCapability): void {
    this.declined.delete(`${appId}\n${capability}`)
  }

  /** Drops every answer this session remembers for the app, such as when it is deleted. */
  forgetApp(appId: string): void {
    for (const key of [...this.declined, ...this.asking.keys()])
      if (key.startsWith(`${appId}\n`)) {
        this.declined.delete(key)
        this.asking.delete(key)
      }
  }

  /** Checks the app declared `ai` and decodes its images, before asking the user anything. */
  private aiRequest(
    appId: string,
    prompt: string,
    system: string | null | undefined,
    images: string[] | null | undefined
  ) {
    this.declared(appId, 'ai')
    return { appId, prompt, system: system ?? null, images: (images ?? []).map(miniappImage) }
  }

  /** Throws unless the app's manifest declares `permission`, before asking the user anything. */
  private declared(appId: string, permission: MiniappPermission): void {
    if (!this.permissions(appId).includes(permission))
      throw new Error(`This app does not declare the "${permission}" permission in owlto.app.json.`)
  }

  /** Resolves once the app may use `capability`; throws when the user declines. */
  private async allow(
    appId: string,
    capability: MiniappCapability,
    ask: MiniappAsker
  ): Promise<void> {
    if (this.store.granted(appId, capability)) return
    const id = `${appId}\n${capability}`
    const declined = `The user did not allow this app to ${DECLINED[capability]}.`
    if (this.declined.has(id)) throw new Error(declined)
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
    throw new Error(declined)
  }
}
