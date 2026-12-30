import { z } from 'zod'
import type { OwltoProviderId } from '../../shared/router.js'
import { OwltoError } from '../app/errors.js'
import type { RouterStore } from './store.js'

/** A decrypted secret, and whether it should be encrypted again with the current key. */
export type DecryptedSecret = { plain: string; stale: boolean }
/** The encryption the credential store needs; Electron's async safeStorage in the app. */
export type SecretCipher = {
  /** Resolves null when secrets can be stored, otherwise why not. */
  unavailable(): Promise<string | null>
  encrypt(plain: string): Promise<string>
  decrypt(encoded: string): Promise<DecryptedSecret>
}

export type CredentialStore = {
  credential(id: string): { type: string; secret: string } | null
  saveCredential(id: string, type: string, secret: string): void
  removeCredential(id: string): void
}

/**
 * One encrypted credential row kept in memory once loaded, re-encrypted on read when stale,
 * and protected against concurrent sign-ins racing an earlier load or save.
 */
export class EncryptedCredential<T> {
  current: T | null = null
  private loading: Promise<void> | null = null

  constructor(
    private readonly store: CredentialStore,
    private readonly cipher: SecretCipher,
    private readonly id: string,
    private readonly codec: {
      parse(type: string, plain: string): T | null
      serialize(value: T): { type: string; plain: string }
    }
  ) {}

  async requireStorage(): Promise<void> {
    const unavailable = await this.cipher.unavailable()
    if (unavailable) throw new OwltoError('secure_storage_unavailable', unavailable)
  }

  load(onRestore: () => void): Promise<void> {
    this.loading ??= this.restore(onRestore)
    return this.loading
  }

  async save(value: T, isCurrent: () => boolean): Promise<void> {
    const { type, plain } = this.codec.serialize(value)
    const encoded = await this.cipher.encrypt(plain)
    if (!isCurrent()) return
    this.store.saveCredential(this.id, type, encoded)
    this.current = value
  }

  forget(): void {
    this.store.removeCredential(this.id)
    this.current = null
  }

  private async restore(onRestore: () => void): Promise<void> {
    const row = this.store.credential(this.id)
    if (!row) return
    let decrypted: DecryptedSecret
    try {
      decrypted = await this.cipher.decrypt(row.secret)
    } catch {
      return
    }
    const value = this.codec.parse(row.type, decrypted.plain)
    if (!value || this.current || this.store.credential(this.id)?.secret !== row.secret) return
    this.current = value
    onRestore()
    if (!decrypted.stale) return
    try {
      const { type, plain } = this.codec.serialize(value)
      const encoded = await this.cipher.encrypt(plain)
      if (this.store.credential(this.id)?.secret === row.secret)
        this.store.saveCredential(this.id, type, encoded)
    } catch {}
  }
}

export type BaseDeviceFlow = {
  attempt: number
  deviceCode: string
  intervalMs: number
  deadline: number
  userCode: string
  verificationUri: string
}

/** Tracks one in-flight OAuth device flow attempt and its polling timer. */
export class DeviceFlowController<TFlow extends BaseDeviceFlow> {
  flow: TFlow | null = null
  attempt = 0
  private timer: ReturnType<typeof setTimeout> | null = null

  stop(): number {
    this.attempt++
    this.flow = null
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    return this.attempt
  }

  schedule(flow: TFlow, poll: (flow: TFlow) => Promise<void>): void {
    this.timer = setTimeout(() => void poll(flow), flow.intervalMs)
  }
}

export const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code'
export const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token'
export const GITHUB_DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
export const GITHUB_REQUEST_TIMEOUT_MS = 15_000

export const githubDeviceCodeSchema = z.object({
  device_code: z.string(),
  user_code: z.string(),
  verification_uri: z.string().url(),
  expires_in: z.number(),
  interval: z.number()
})
export const githubTokenReplySchema = z.object({
  access_token: z.string().optional(),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional(),
  error: z.string().optional(),
  interval: z.number().optional()
})
export type GitHubTokenReply = z.infer<typeof githubTokenReplySchema>

export async function postGitHubForm(
  http: typeof fetch,
  url: string,
  fields: Record<string, string>
): Promise<unknown> {
  const response = await http(url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
    signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS)
  })
  if (!response.ok) throw new Error(`GitHub returned ${response.status}.`)
  return response.json()
}

/** One poll of GitHub's OAuth device flow: schedules the next poll, completes, or finishes on failure. */
export async function pollGitHubDeviceFlow<TFlow extends BaseDeviceFlow>(
  flows: DeviceFlowController<TFlow>,
  flow: TFlow,
  http: typeof fetch,
  clientId: string,
  onToken: (flow: TFlow, accessToken: string, reply: GitHubTokenReply) => Promise<void>,
  onFinish: (failure: 'expired' | 'denied') => void
): Promise<void> {
  const again = () =>
    flows.schedule(flow, (next) =>
      pollGitHubDeviceFlow(flows, next, http, clientId, onToken, onFinish)
    )
  if (flow.attempt !== flows.attempt) return
  if (Date.now() >= flow.deadline) return onFinish('expired')
  let reply: GitHubTokenReply
  try {
    reply = githubTokenReplySchema.parse(
      await postGitHubForm(http, GITHUB_TOKEN_URL, {
        client_id: clientId,
        device_code: flow.deviceCode,
        grant_type: GITHUB_DEVICE_GRANT
      })
    )
  } catch {
    if (flow.attempt === flows.attempt) again()
    return
  }
  if (flow.attempt !== flows.attempt) return
  if (reply.access_token) return onToken(flow, reply.access_token, reply)
  if (reply.error === 'authorization_pending') return again()
  if (reply.error === 'slow_down') {
    flow.intervalMs = reply.interval === undefined ? flow.intervalMs + 5000 : reply.interval * 1000
    return again()
  }
  onFinish(reply.error === 'access_denied' ? 'denied' : 'expired')
}

/**
 * Router model API keys. Keys are decrypted only in the main process and only
 * when a request is about to be sent; the renderer can write and delete them
 * but never read them back.
 */
export class RouterCredentials {
  constructor(
    private readonly store: RouterStore,
    private readonly cipher: SecretCipher
  ) {}
  configured(): OwltoProviderId[] {
    return this.store.credentialIds() as OwltoProviderId[]
  }
  has(providerId: OwltoProviderId): boolean {
    return this.store.credential(providerId)?.type === 'api_key'
  }
  async key(providerId: OwltoProviderId): Promise<string | null> {
    const row = this.store.credential(providerId)
    if (!row || row.type !== 'api_key') return null
    let secret: DecryptedSecret
    try {
      secret = await this.cipher.decrypt(row.secret)
    } catch {
      return null
    }
    if (secret.stale) await this.reEncrypt(providerId, row.secret, secret.plain)
    return secret.plain
  }
  async setKey(providerId: OwltoProviderId, key: string): Promise<void> {
    const reason = await this.cipher.unavailable()
    if (reason) throw new OwltoError('secure_storage_unavailable', reason)
    this.store.saveCredential(providerId, 'api_key', await this.cipher.encrypt(key))
  }
  remove(providerId: OwltoProviderId): void {
    this.store.removeCredential(providerId)
  }
  /** Best effort: the key still works if this fails, and a key changed meanwhile is kept. */
  private async reEncrypt(providerId: OwltoProviderId, previous: string, key: string) {
    try {
      const encoded = await this.cipher.encrypt(key)
      if (this.store.credential(providerId)?.secret === previous)
        this.store.saveCredential(providerId, 'api_key', encoded)
    } catch {}
  }
}
