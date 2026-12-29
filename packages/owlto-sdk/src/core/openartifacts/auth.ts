import { z } from 'zod'
import {
  normalizeOpenArtifactsServer,
  type OpenArtifactsAccount,
  type OpenArtifactsFailure,
  type OpenArtifactsMethod
} from '../../shared/openartifacts.js'
import { OwltoError } from '../app/errors.js'
import type { DecryptedSecret, SecretCipher } from '../router/credentials.js'
import { OpenArtifactsClient, OpenArtifactsError, type OpenArtifactsHttp } from './client.js'

const CREDENTIAL_ID = 'openartifacts'
const DEVICE_TYPE = 'openartifacts_device'
const KEY_TYPE = 'openartifacts_key'
/** A server that asks for `slow_down` without an interval gets this much more each time. */
const SLOW_DOWN_MS = 5000

const connectionSchema = z.object({
  server: z.string(),
  credential: z.string(),
  tokenId: z.string().nullable()
})
/** The stored connection, decrypted: one server and the credential Owlto uses there. */
type Connection = z.infer<typeof connectionSchema> & { method: OpenArtifactsMethod }
type Flow = {
  attempt: number
  server: string
  deviceCode: string
  intervalMs: number
  deadline: number
  userCode: string
  verificationUri: string
}

/** The credential rows the connection needs; `RouterStore` in the app. */
export type OpenArtifactsCredentialStore = {
  credential(id: string): { type: string; secret: string } | null
  saveCredential(id: string, type: string, secret: string): void
  removeCredential(id: string): void
}

/**
 * The user's one OpenArtifacts connection: an account token from the server's device flow, or
 * a publisher key the user pasted (a self-hosted server without browser sign-in). Connecting
 * replaces the last one. The credential stays in the main process, encrypted at rest; agents
 * only ever get tools that use it.
 */
export class OpenArtifactsAuth {
  private flow: Flow | null = null
  private failure: OpenArtifactsFailure | null = null
  private attempt = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private current: Connection | null = null
  private loading: Promise<void> | null = null

  constructor(
    private readonly store: OpenArtifactsCredentialStore,
    private readonly cipher: SecretCipher,
    private readonly emit: (account: OpenArtifactsAccount) => void,
    /** What the approval page says this machine is, such as "Owlto on Studio". */
    private readonly label: () => string,
    private readonly http: OpenArtifactsHttp = fetch
  ) {}

  account(): OpenArtifactsAccount {
    if (this.flow)
      return {
        status: 'pending',
        server: this.flow.server,
        userCode: this.flow.userCode,
        verificationUri: this.flow.verificationUri,
        expiresAt: new Date(this.flow.deadline).toISOString()
      }
    const connection = this.current
    return connection
      ? {
          status: 'signed-in',
          server: connection.server,
          method: connection.method,
          failure: this.failure
        }
      : { status: 'signed-out', failure: this.failure }
  }

  /** Decrypts the stored connection once; one that cannot be decrypted reads as signed out. */
  load(): Promise<void> {
    this.loading ??= this.restore()
    return this.loading
  }

  /** A client for the connected server, or null while signed out. */
  client(): OpenArtifactsClient | null {
    const connection = this.current
    return connection
      ? new OpenArtifactsClient(connection.server, connection.credential, this.http)
      : null
  }

  /** Starts the device flow on `server`; the account turns pending with the code to approve. */
  async signIn(serverText: string): Promise<OpenArtifactsAccount> {
    await this.requireStorage()
    this.stopFlow()
    this.failure = null
    const attempt = this.attempt
    const server = this.server(serverText)
    const client = new OpenArtifactsClient(server, null, this.http)
    if (!(await client.health())) return this.failUnless(attempt, 'not-a-server')
    try {
      const code = await client.deviceCode(this.label().slice(0, 80))
      if (attempt !== this.attempt) return this.account()
      this.flow = {
        attempt,
        server,
        deviceCode: code.device_code,
        intervalMs: Math.max(code.interval, 1) * 1000,
        deadline: Date.now() + code.expires_in * 1000,
        userCode: code.user_code,
        verificationUri: code.verification_uri_complete ?? code.verification_uri
      }
      this.schedule(this.flow)
    } catch (error) {
      // A server without browser sign-in has no device routes.
      const failure =
        error instanceof OpenArtifactsError && error.status === 404 ? 'no-sign-in' : 'network'
      return this.failUnless(attempt, failure)
    }
    return this.publish()
  }

  /** Uses a publisher key, once the server accepts it. */
  async connectKey(serverText: string, key: string): Promise<OpenArtifactsAccount> {
    await this.requireStorage()
    this.stopFlow()
    this.failure = null
    const attempt = this.attempt
    const server = this.server(serverText)
    const client = new OpenArtifactsClient(server, key, this.http)
    if (!(await client.health())) return this.failUnless(attempt, 'not-a-server')
    try {
      await client.listDocs(1)
    } catch (error) {
      const failure =
        error instanceof OpenArtifactsError && error.status === 401 ? 'invalid-key' : 'network'
      return this.failUnless(attempt, failure)
    }
    if (attempt !== this.attempt) return this.account()
    await this.save({ server, method: 'key', credential: key, tokenId: null }, attempt)
    return this.publish()
  }

  cancelSignIn(): void {
    this.stopFlow()
    this.failure = null
    this.publish()
  }

  /** Forgets the credential here; a device token stays listed on the server until revoked there. */
  signOut(): void {
    this.stopFlow()
    this.forget()
    this.failure = null
    this.publish()
  }

  /** The server refused the stored credential, so the user has to connect again. */
  invalidate(): void {
    this.forget()
    this.failure = 'revoked'
    this.publish()
  }

  close(): void {
    this.stopFlow()
  }

  private server(text: string): string {
    const server = normalizeOpenArtifactsServer(text)
    if (!server)
      throw new OwltoError('invalid_request', 'Enter the https address of an OpenArtifacts server.')
    return server
  }
  private async requireStorage(): Promise<void> {
    const unavailable = await this.cipher.unavailable()
    if (unavailable) throw new OwltoError('secure_storage_unavailable', unavailable)
  }
  private failUnless(attempt: number, failure: OpenArtifactsFailure): OpenArtifactsAccount {
    if (attempt !== this.attempt) return this.account()
    this.failure = failure
    return this.publish()
  }

  private async restore(): Promise<void> {
    const row = this.store.credential(CREDENTIAL_ID)
    if (!row) return
    const decrypted = await this.decrypt(row.secret)
    const connection = decrypted && parseConnection(row.type, decrypted.plain)
    // A connection made while this ran is newer than the stored one it read.
    if (!connection || this.current || this.store.credential(CREDENTIAL_ID)?.secret !== row.secret)
      return
    this.current = connection
    this.publish()
    if (decrypted.stale) await this.reEncrypt(row.secret, connection)
  }
  private async decrypt(secret: string): Promise<DecryptedSecret | null> {
    try {
      return await this.cipher.decrypt(secret)
    } catch {
      return null
    }
  }
  /** Best effort: the stored secret still works if this fails. */
  private async reEncrypt(previous: string, connection: Connection): Promise<void> {
    try {
      const encoded = await this.cipher.encrypt(serialize(connection))
      if (this.store.credential(CREDENTIAL_ID)?.secret === previous)
        this.store.saveCredential(CREDENTIAL_ID, typeOf(connection), encoded)
    } catch {}
  }
  /** Encrypts and stores a connection, unless a newer attempt replaced this one meanwhile. */
  private async save(connection: Connection, attempt: number): Promise<void> {
    const encoded = await this.cipher.encrypt(serialize(connection))
    if (attempt !== this.attempt) return
    this.store.saveCredential(CREDENTIAL_ID, typeOf(connection), encoded)
    this.current = connection
  }
  private forget(): void {
    this.store.removeCredential(CREDENTIAL_ID)
    this.current = null
  }

  private publish(): OpenArtifactsAccount {
    const account = this.account()
    this.emit(account)
    return account
  }
  private stopFlow(): void {
    this.attempt++
    this.flow = null
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }
  private schedule(flow: Flow): void {
    this.timer = setTimeout(() => void this.poll(flow), flow.intervalMs)
  }
  private finishFlow(failure: OpenArtifactsFailure | null): void {
    this.stopFlow()
    this.failure = failure
    this.publish()
  }

  private async poll(flow: Flow): Promise<void> {
    if (flow.attempt !== this.attempt) return
    if (Date.now() >= flow.deadline) return this.finishFlow('expired')
    const client = new OpenArtifactsClient(flow.server, null, this.http)
    let token: { token: string; tokenId: string | null }
    try {
      token = await client.deviceToken(flow.deviceCode)
    } catch (error) {
      if (flow.attempt !== this.attempt) return
      const code = error instanceof OpenArtifactsError ? error.code : 'network'
      if (code === 'authorization_pending') return this.schedule(flow)
      if (code === 'slow_down') {
        flow.intervalMs += SLOW_DOWN_MS
        return this.schedule(flow)
      }
      if (code === 'access_denied') return this.finishFlow('denied')
      if (code === 'expired_token') return this.finishFlow('expired')
      // A dropped request or a server hiccup says nothing about the code, which stays good.
      return this.schedule(flow)
    }
    if (flow.attempt !== this.attempt) return
    const connection: Connection = {
      server: flow.server,
      method: 'device',
      credential: token.token,
      tokenId: token.tokenId
    }
    try {
      await this.save(connection, flow.attempt)
    } catch {
      if (flow.attempt === this.attempt) this.finishFlow('network')
      return
    }
    if (flow.attempt === this.attempt) this.finishFlow(null)
  }
}

function typeOf(connection: Connection): string {
  return connection.method === 'device' ? DEVICE_TYPE : KEY_TYPE
}
function serialize(connection: Connection): string {
  const { method: _method, ...stored } = connection
  return JSON.stringify(stored)
}
/** Reads a decrypted credential row; null when its type or shape is unknown. */
function parseConnection(type: string, plain: string): Connection | null {
  const method = type === DEVICE_TYPE ? 'device' : type === KEY_TYPE ? 'key' : null
  if (!method) return null
  try {
    const parsed = connectionSchema.safeParse(JSON.parse(plain))
    return parsed.success ? { ...parsed.data, method } : null
  } catch {
    return null
  }
}
