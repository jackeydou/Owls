import { z } from 'zod'
import {
  normalizeOpenArtifactsServer,
  type OpenArtifactsAccount,
  type OpenArtifactsFailure,
  type OpenArtifactsMethod
} from '../../shared/openartifacts.js'
import { OwltoError } from '../app/errors.js'
import {
  type BaseDeviceFlow,
  type CredentialStore,
  DeviceFlowController,
  EncryptedCredential,
  type SecretCipher
} from '../router/credentials.js'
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
type Flow = BaseDeviceFlow & { server: string }

/** The credential rows the connection needs; `RouterStore` in the app. */
export type OpenArtifactsCredentialStore = CredentialStore

/**
 * The user's one OpenArtifacts connection: an account token from the server's device flow, or
 * a publisher key the user pasted (a self-hosted server without browser sign-in). Connecting
 * replaces the last one. The credential stays in the main process, encrypted at rest; agents
 * only ever get tools that use it.
 */
export class OpenArtifactsAuth {
  private readonly flows = new DeviceFlowController<Flow>()
  private readonly credential: EncryptedCredential<Connection>
  private failure: OpenArtifactsFailure | null = null

  constructor(
    store: OpenArtifactsCredentialStore,
    cipher: SecretCipher,
    private readonly emit: (account: OpenArtifactsAccount) => void,
    /** What the approval page says this machine is, such as "Owlto on Studio". */
    private readonly label: () => string,
    private readonly http: OpenArtifactsHttp = fetch
  ) {
    this.credential = new EncryptedCredential(store, cipher, CREDENTIAL_ID, {
      parse: parseConnection,
      serialize: serializeConnection
    })
  }

  account(): OpenArtifactsAccount {
    if (this.flows.flow)
      return {
        status: 'pending',
        server: this.flows.flow.server,
        userCode: this.flows.flow.userCode,
        verificationUri: this.flows.flow.verificationUri,
        expiresAt: new Date(this.flows.flow.deadline).toISOString()
      }
    const connection = this.credential.current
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
    return this.credential.load(() => this.publish())
  }

  /** A client for the connected server, or null while signed out. */
  client(): OpenArtifactsClient | null {
    const connection = this.credential.current
    return connection
      ? new OpenArtifactsClient(connection.server, connection.credential, this.http)
      : null
  }

  /** Starts the device flow on `server`; the account turns pending with the code to approve. */
  async signIn(serverText: string): Promise<OpenArtifactsAccount> {
    await this.credential.requireStorage()
    const attempt = this.flows.stop()
    this.failure = null
    const server = this.server(serverText)
    const client = new OpenArtifactsClient(server, null, this.http)
    if (!(await client.health())) return this.failUnless(attempt, 'not-a-server')
    try {
      const code = await client.deviceCode(this.label().slice(0, 80))
      if (attempt !== this.flows.attempt) return this.account()
      this.flows.flow = {
        attempt,
        server,
        deviceCode: code.device_code,
        intervalMs: Math.max(code.interval, 1) * 1000,
        deadline: Date.now() + code.expires_in * 1000,
        userCode: code.user_code,
        verificationUri: code.verification_uri_complete ?? code.verification_uri
      }
      this.flows.schedule(this.flows.flow, (flow) => this.poll(flow))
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
    await this.credential.requireStorage()
    const attempt = this.flows.stop()
    this.failure = null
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
    if (attempt !== this.flows.attempt) return this.account()
    await this.credential.save(
      { server, method: 'key', credential: key, tokenId: null },
      () => attempt === this.flows.attempt
    )
    return this.publish()
  }

  cancelSignIn(): void {
    this.flows.stop()
    this.failure = null
    this.publish()
  }

  /** Forgets the credential here; a device token stays listed on the server until revoked there. */
  signOut(): void {
    this.flows.stop()
    this.credential.forget()
    this.failure = null
    this.publish()
  }

  /** The server refused the stored credential, so the user has to connect again. */
  invalidate(): void {
    this.credential.forget()
    this.failure = 'revoked'
    this.publish()
  }

  close(): void {
    this.flows.stop()
  }

  private server(text: string): string {
    const server = normalizeOpenArtifactsServer(text)
    if (!server)
      throw new OwltoError('invalid_request', 'Enter the https address of an OpenArtifacts server.')
    return server
  }

  private failUnless(attempt: number, failure: OpenArtifactsFailure): OpenArtifactsAccount {
    if (attempt !== this.flows.attempt) return this.account()
    this.failure = failure
    return this.publish()
  }

  private publish(): OpenArtifactsAccount {
    const account = this.account()
    this.emit(account)
    return account
  }

  private finishFlow(failure: OpenArtifactsFailure | null): void {
    this.flows.stop()
    this.failure = failure
    this.publish()
  }

  private async poll(flow: Flow): Promise<void> {
    if (flow.attempt !== this.flows.attempt) return
    if (Date.now() >= flow.deadline) return this.finishFlow('expired')
    const client = new OpenArtifactsClient(flow.server, null, this.http)
    let token: { token: string; tokenId: string | null }
    try {
      token = await client.deviceToken(flow.deviceCode)
    } catch (error) {
      if (flow.attempt !== this.flows.attempt) return
      const code = error instanceof OpenArtifactsError ? error.code : 'network'
      if (code === 'authorization_pending')
        return this.flows.schedule(flow, (next) => this.poll(next))
      if (code === 'slow_down') {
        flow.intervalMs += SLOW_DOWN_MS
        return this.flows.schedule(flow, (next) => this.poll(next))
      }
      if (code === 'access_denied') return this.finishFlow('denied')
      if (code === 'expired_token') return this.finishFlow('expired')
      // A dropped request or a server hiccup says nothing about the code, which stays good.
      return this.flows.schedule(flow, (next) => this.poll(next))
    }
    if (flow.attempt !== this.flows.attempt) return
    const connection: Connection = {
      server: flow.server,
      method: 'device',
      credential: token.token,
      tokenId: token.tokenId
    }
    try {
      await this.credential.save(connection, () => flow.attempt === this.flows.attempt)
    } catch {
      if (flow.attempt === this.flows.attempt) this.finishFlow('network')
      return
    }
    if (flow.attempt === this.flows.attempt) this.finishFlow(null)
  }
}

function serializeConnection(connection: Connection): { type: string; plain: string } {
  const { method, ...stored } = connection
  return { type: method === 'device' ? DEVICE_TYPE : KEY_TYPE, plain: JSON.stringify(stored) }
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
