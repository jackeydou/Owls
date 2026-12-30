import { z } from 'zod'
import {
  REMOTE_RELAY_PROVIDERS,
  type RemoteRelayAccount,
  type RemoteRelayMac,
  type RemoteRelayProvider,
  type RemoteRelaySignInFailure
} from '../../shared/remote.js'
import { OwltoError } from '../app/errors.js'
import type { GitHubCredentialStore } from '../github/auth.js'
import {
  type BaseDeviceFlow,
  DeviceFlowController,
  EncryptedCredential,
  GITHUB_DEVICE_CODE_URL,
  GITHUB_REQUEST_TIMEOUT_MS,
  githubDeviceCodeSchema,
  pollGitHubDeviceFlow,
  postGitHubForm,
  type SecretCipher
} from '../router/credentials.js'

/**
 * Identity providers a Mac signs in to the relay with. Each runs a device flow that ends in a
 * token the relay checks once (`POST /v1/account/login`); only GitHub exists so far.
 *
 * Owlto's own GitHub OAuth App for the relay, "Owlto Relay". It asks for no scope, so its
 * token can only read a public profile; it is not the app's GitHub connection. Public by
 * design: the device flow needs no client secret.
 */
export const RELAY_CLIENT_ID = 'Ov23liMVwICtVSHS13Jr'
const CREDENTIAL_ID = 'relay'
/** A relay with `ALLOWED_LOGINS` turned the account away (403). */
class NotAllowed extends OwltoError {
  constructor() {
    super('remote_relay_login', 'This relay does not let this account in.')
  }
}
const CREDENTIAL_TYPE = 'relay_session'

const storedSchema = z.object({
  session: z.string(),
  provider: z.enum(REMOTE_RELAY_PROVIDERS),
  login: z.string()
})
type Stored = z.infer<typeof storedSchema>
const macsReplySchema = z.object({
  mailboxes: z.array(
    z.object({
      mailbox: z.string(),
      name: z.string().nullable(),
      claimedAt: z.number(),
      thisMac: z.boolean(),
      online: z.boolean(),
      lastHostAt: z.number().nullable()
    })
  )
})
type Flow = BaseDeviceFlow & { provider: RemoteRelayProvider }

export type RelayAccountOptions = {
  store: GitHubCredentialStore
  cipher: SecretCipher
  /** The relay's WebSocket base URL now; account requests go to its https twin. */
  relayUrl: () => string
  /** This Mac's name, shown on the account's list of Macs. */
  deviceName: () => string
  /** Signed in, signed out, or the sign-in moved on. */
  changed: () => void
  http?: typeof fetch
}

/**
 * This Mac's relay account. The GitHub token from the device flow goes to the relay once,
 * which checks who it is and hands back a relay session; only that session is kept,
 * encrypted. The relay can end it at any time (sign out, the Mac removed on another Mac),
 * and every host connect shows it again.
 */
export class RelayAccount {
  private readonly options: RelayAccountOptions
  private readonly http: typeof fetch
  private readonly credential: EncryptedCredential<Stored>
  private readonly flows = new DeviceFlowController<Flow>()
  private failure: RemoteRelaySignInFailure | null = null

  constructor(options: RelayAccountOptions) {
    this.options = options
    this.http = options.http ?? fetch
    this.credential = new EncryptedCredential(options.store, options.cipher, CREDENTIAL_ID, {
      parse: (type, plain) => {
        if (type !== CREDENTIAL_TYPE) return null
        try {
          const parsed = storedSchema.safeParse(JSON.parse(plain))
          return parsed.success ? parsed.data : null
        } catch {
          return null
        }
      },
      serialize: (value) => ({ type: CREDENTIAL_TYPE, plain: JSON.stringify(value) })
    })
  }

  state(): RemoteRelayAccount {
    if (this.flows.flow)
      return {
        status: 'pending',
        provider: this.flows.flow.provider,
        userCode: this.flows.flow.userCode,
        verificationUri: this.flows.flow.verificationUri,
        expiresAt: new Date(this.flows.flow.deadline).toISOString()
      }
    const current = this.credential.current
    return current
      ? { status: 'signed-in', provider: current.provider, login: current.login }
      : { status: 'signed-out', failure: this.failure }
  }

  /** The relay session for the host hello; null when this Mac is not signed in. */
  async session(): Promise<string | null> {
    await this.load()
    return this.credential.current?.session ?? null
  }

  /** The loaded session, without waiting for `load()`; null when there is none yet. */
  loadedSession(): string | null {
    return this.credential.current?.session ?? null
  }

  load(): Promise<void> {
    return this.credential.load(() => this.options.changed())
  }

  /** Starts `provider`'s device flow; its code shows in `state()` until it ends. */
  async signIn(provider: RemoteRelayProvider): Promise<void> {
    await this.credential.requireStorage()
    const attempt = this.flows.stop()
    this.failure = null
    try {
      const code = githubDeviceCodeSchema.parse(
        await postGitHubForm(this.http, GITHUB_DEVICE_CODE_URL, { client_id: RELAY_CLIENT_ID })
      )
      if (attempt !== this.flows.attempt) return
      this.flows.flow = {
        provider,
        attempt,
        deviceCode: code.device_code,
        intervalMs: code.interval * 1000,
        deadline: Date.now() + code.expires_in * 1000,
        userCode: code.user_code,
        verificationUri: code.verification_uri
      }
      this.flows.schedule(this.flows.flow, (flow) =>
        pollGitHubDeviceFlow(
          this.flows,
          flow,
          this.http,
          RELAY_CLIENT_ID,
          (f, token) => this.complete(f, token),
          (failure) => this.finishFlow(failure)
        )
      )
    } catch {
      if (attempt === this.flows.attempt) this.failure = 'network'
    }
    this.options.changed()
  }

  cancelSignIn(): void {
    this.flows.stop()
    this.failure = null
    this.options.changed()
  }

  /** Ends the session on the relay (best effort) and forgets it here. */
  async signOut(): Promise<void> {
    this.flows.stop()
    const session = await this.session()
    this.forget(null)
    if (session) await this.relay('DELETE', '/session', session).catch(() => null)
  }

  /** The relay turned the stored session down: this Mac has to sign in again. */
  invalidate(): void {
    if (!this.credential.current) return
    this.forget('expired')
  }

  async macs(): Promise<RemoteRelayMac[]> {
    const session = await this.requireSession()
    const reply = await this.relay('GET', '', session)
    return [...macsReplySchema.parse(reply).mailboxes].sort(
      (a, b) => Number(b.thisMac) - Number(a.thisMac) || a.claimedAt - b.claimedAt
    )
  }

  /** Leaves a note for another of this account's Macs; the relay queues it for that Mac. */
  async introduce(mailbox: string, item: string): Promise<void> {
    const session = await this.requireSession()
    try {
      await this.relay('POST', '/introduce', session, { to: mailbox, item })
    } catch (error) {
      // An older relay has no such route; the error names the status.
      if (error instanceof OwltoError && /returned 404/.test(error.message))
        throw new OwltoError('remote_unsupported', 'That Mac is not on this relay account now.')
      throw error
    }
  }

  async removeMac(mailbox: string): Promise<RemoteRelayMac[]> {
    const session = await this.requireSession()
    await this.relay('DELETE', `/mailbox/${mailbox}`, session)
    // Removing this Mac's own mailbox ends its own session too.
    const own = this.credential.current?.session === session ? await this.check(session) : true
    return own ? this.macs() : []
  }

  close(): void {
    this.flows.stop()
  }

  private async requireSession(): Promise<string> {
    const session = await this.session()
    if (!session) throw new OwltoError('remote_relay_login', 'Sign in to the relay first.')
    return session
  }

  private async check(session: string): Promise<boolean> {
    try {
      await this.relay('GET', '', session)
      return true
    } catch (error) {
      if (error instanceof OwltoError && error.code === 'remote_relay_login') return false
      throw error
    }
  }

  private forget(failure: RemoteRelaySignInFailure | null): void {
    this.credential.forget()
    this.failure = failure
    this.options.changed()
  }

  private finishFlow(failure: RemoteRelaySignInFailure | null): void {
    this.flows.stop()
    this.failure = failure
    this.options.changed()
  }

  /** Trades the provider's token for a relay session; the token is not kept. */
  private async complete(flow: Flow, token: string): Promise<void> {
    try {
      const stored = storedSchema.parse(
        await this.relay('POST', '/login', null, {
          provider: flow.provider,
          token,
          name: this.options.deviceName()
        })
      )
      await this.credential.save(stored, () => flow.attempt === this.flows.attempt)
      if (flow.attempt === this.flows.attempt) this.finishFlow(null)
    } catch (error) {
      if (flow.attempt === this.flows.attempt)
        this.finishFlow(error instanceof NotAllowed ? 'not_allowed' : 'relay')
    }
  }

  /** One `/v1/account…` request. A 401 throws `remote_relay_login` and forgets a matching session. */
  private async relay(
    method: string,
    path: string,
    session: string | null,
    body?: unknown
  ): Promise<unknown> {
    const base = this.options.relayUrl().replace(/^ws/, 'http').replace(/\/+$/, '')
    const response = await this.http(`${base}/v1/account${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(session ? { Authorization: `Bearer ${session}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS)
    })
    if (response.status === 401) {
      if (session && this.credential.current?.session === session) this.invalidate()
      throw new OwltoError('remote_relay_login', 'The relay sign-in has ended. Sign in again.')
    }
    if (response.status === 403) throw new NotAllowed()
    if (response.status === 429)
      throw new OwltoError('remote_unreachable', 'The relay is busy. Try again in a minute.')
    if (!response.ok)
      throw new OwltoError('remote_unreachable', `The relay returned ${response.status}.`)
    return response.json()
  }
}
