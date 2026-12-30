import { z } from 'zod'
import type { GitHubAccount, GitHubAuthMethod, GitHubSignInFailure } from '../../shared/github.js'
import {
  type BaseDeviceFlow,
  type CredentialStore,
  DeviceFlowController,
  EncryptedCredential,
  GITHUB_DEVICE_CODE_URL,
  GITHUB_REQUEST_TIMEOUT_MS,
  GITHUB_TOKEN_URL,
  type GitHubTokenReply,
  githubDeviceCodeSchema,
  githubTokenReplySchema,
  pollGitHubDeviceFlow,
  postGitHubForm,
  type SecretCipher
} from '../router/credentials.js'
import { readGhToken } from './gh-cli.js'

/** Public by design: the device flow needs no client secret, so nothing here is sensitive. */
const CLIENT_ID = 'Iv23liQOfnIqy0qK4839'
const USER_URL = 'https://api.github.com/user'
const CREDENTIAL_ID = 'github'
const CREDENTIAL_TYPE = 'github_app_user'
const GH_CLI_TYPE = 'github_gh_cli'
const TOKEN_TYPE = 'github_token'
/** Refresh a little early so a token never expires between reading it and using it. */
const EXPIRY_MARGIN_MS = 60_000

const sessionSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string().nullable(),
  expiresAt: z.number().nullable(),
  login: z.string()
})
type Session = z.infer<typeof sessionSchema>
/** `gh` keeps its own token, so this connection stores only who it belongs to. */
const ghCliSchema = z.object({ login: z.string() })
const tokenSchema = z.object({ token: z.string(), login: z.string() })
/** The stored connection, decrypted. */
type Connection =
  | { method: 'app'; session: Session }
  | { method: 'gh-cli'; login: string }
  | { method: 'token'; token: string; login: string }

export type GitHubHttp = typeof fetch
/** The credential rows the sign-in needs; `RouterStore` in the app. */
export type GitHubCredentialStore = CredentialStore

/**
 * The user's one GitHub connection: the GitHub App through the device flow, the
 * local `gh` sign-in, or a personal access token. Connecting replaces the last
 * one. Tokens stay in the main process and are encrypted at rest; the stored
 * connection is decrypted once by `load()` and kept in memory after that. An App
 * refresh token works once, so this class is the only thing that refreshes it,
 * and only one refresh runs at a time.
 */
export class GitHubAuth {
  private readonly flows = new DeviceFlowController<BaseDeviceFlow>()
  private readonly credential: EncryptedCredential<Connection>
  private failure: GitHubSignInFailure | null = null
  private refreshing: Promise<string | null> | null = null

  constructor(
    store: GitHubCredentialStore,
    cipher: SecretCipher,
    private readonly emit: (account: GitHubAccount) => void,
    private readonly http: GitHubHttp = fetch,
    private readonly ghToken: () => Promise<string | null> = readGhToken
  ) {
    this.credential = new EncryptedCredential(store, cipher, CREDENTIAL_ID, {
      parse: parseConnection,
      serialize: serializeConnection
    })
  }

  account(): GitHubAccount {
    if (this.flows.flow)
      return {
        status: 'pending',
        userCode: this.flows.flow.userCode,
        verificationUri: this.flows.flow.verificationUri,
        expiresAt: new Date(this.flows.flow.deadline).toISOString()
      }
    const connection = this.credential.current
    return connection
      ? {
          status: 'signed-in',
          login: login(connection),
          method: connection.method,
          failure: this.failure
        }
      : { status: 'signed-out', failure: this.failure }
  }

  /** How the user is connected, or null when they are not. */
  method(): GitHubAuthMethod | null {
    return this.credential.current?.method ?? null
  }

  /**
   * Decrypts the stored connection and publishes it. Runs once; a stored secret
   * that cannot be decrypted reads as signed out.
   */
  load(): Promise<void> {
    return this.credential.load(() => this.publish())
  }

  /** Uses the local `gh` sign-in, whose token is read for each request and never stored. */
  async connectGhCli(): Promise<GitHubAccount> {
    await this.credential.requireStorage()
    this.flows.stop()
    this.failure = null
    const token = await this.ghToken()
    if (!token) return this.fail('gh-unavailable')
    return this.connect(token, 'network', (login) => ({ method: 'gh-cli', login }))
  }

  /** Uses a personal access token, once GitHub confirms it works. */
  async connectToken(token: string): Promise<GitHubAccount> {
    await this.credential.requireStorage()
    this.flows.stop()
    this.failure = null
    return this.connect(token, 'invalid-token', (login) => ({ method: 'token', token, login }))
  }

  async signIn(): Promise<GitHubAccount> {
    await this.credential.requireStorage()
    const attempt = this.flows.stop()
    this.failure = null
    try {
      const code = githubDeviceCodeSchema.parse(
        await postGitHubForm(this.http, GITHUB_DEVICE_CODE_URL, { client_id: CLIENT_ID })
      )
      if (attempt !== this.flows.attempt) return this.account()
      this.flows.flow = {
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
          CLIENT_ID,
          (f, token, reply) => this.complete(f, token, reply),
          (failure) => this.finishFlow(failure)
        )
      )
    } catch {
      if (attempt === this.flows.attempt) this.failure = 'network'
    }
    return this.publish()
  }

  cancelSignIn(): void {
    this.flows.stop()
    this.failure = null
    this.publish()
  }

  signOut(): void {
    this.flows.stop()
    this.credential.forget()
    this.failure = null
    this.publish()
  }

  /** An access token for a request; null when the user has to sign in. */
  async token(): Promise<string | null> {
    await this.load()
    const connection = this.credential.current
    if (!connection) return null
    if (connection.method === 'gh-cli') return this.ghToken()
    if (connection.method === 'token') return connection.token
    const { session } = connection
    if (session.expiresAt === null || session.expiresAt - EXPIRY_MARGIN_MS > Date.now())
      return session.accessToken
    this.refreshing ??= this.refresh(session).finally(() => {
      this.refreshing = null
    })
    return this.refreshing
  }

  /** GitHub rejected the stored token, so the user has to sign in again. */
  invalidate(): void {
    this.credential.forget()
    this.failure = 'expired'
    this.publish()
  }

  close(): void {
    this.flows.stop()
  }

  private fail(failure: GitHubSignInFailure): GitHubAccount {
    this.failure = failure
    return this.publish()
  }

  private async connect(
    token: string,
    failure: GitHubSignInFailure,
    connection: (login: string) => Connection
  ): Promise<GitHubAccount> {
    const attempt = this.flows.attempt
    try {
      const login = await this.login(token)
      if (attempt !== this.flows.attempt) return this.account()
      await this.credential.save(connection(login), () => attempt === this.flows.attempt)
    } catch {
      return attempt === this.flows.attempt ? this.fail(failure) : this.account()
    }
    return this.publish()
  }

  private publish(): GitHubAccount {
    const account = this.account()
    this.emit(account)
    return account
  }

  private finishFlow(failure: GitHubSignInFailure | null): void {
    this.flows.stop()
    this.failure = failure
    this.publish()
  }

  private async complete(
    flow: BaseDeviceFlow,
    accessToken: string,
    reply: GitHubTokenReply
  ): Promise<void> {
    try {
      const login = await this.login(accessToken)
      if (flow.attempt !== this.flows.attempt) return
      await this.credential.save(
        appConnection(accessToken, reply, login),
        () => flow.attempt === this.flows.attempt
      )
      if (flow.attempt !== this.flows.attempt) return
      this.finishFlow(null)
    } catch {
      if (flow.attempt === this.flows.attempt) this.finishFlow('network')
    }
  }

  private async refresh(session: Session): Promise<string | null> {
    if (!session.refreshToken) {
      this.invalidate()
      return null
    }
    // A failed request leaves the session alone; only GitHub's own answer ends it.
    const reply = githubTokenReplySchema.parse(
      await postGitHubForm(this.http, GITHUB_TOKEN_URL, {
        client_id: CLIENT_ID,
        grant_type: 'refresh_token',
        refresh_token: session.refreshToken
      })
    )
    if (!reply.access_token) {
      this.invalidate()
      return null
    }
    // The old refresh token is spent, so the new one is kept unless the session was replaced.
    await this.credential.save(
      appConnection(reply.access_token, reply, session.login),
      () => this.credential.current?.method === 'app' && this.credential.current.session === session
    )
    return reply.access_token
  }

  private async login(accessToken: string): Promise<string> {
    const response = await this.http(USER_URL, {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS)
    })
    if (!response.ok) throw new Error(`GitHub returned ${response.status}.`)
    return z.object({ login: z.string() }).parse(await response.json()).login
  }
}

function appConnection(accessToken: string, reply: GitHubTokenReply, login: string): Connection {
  return {
    method: 'app',
    session: {
      accessToken,
      refreshToken: reply.refresh_token ?? null,
      expiresAt: reply.expires_in === undefined ? null : Date.now() + reply.expires_in * 1000,
      login
    }
  }
}
function login(connection: Connection): string {
  return connection.method === 'app' ? connection.session.login : connection.login
}
function serializeConnection(connection: Connection): { type: string; plain: string } {
  if (connection.method === 'app')
    return { type: CREDENTIAL_TYPE, plain: JSON.stringify(connection.session) }
  if (connection.method === 'gh-cli')
    return { type: GH_CLI_TYPE, plain: JSON.stringify({ login: connection.login }) }
  return {
    type: TOKEN_TYPE,
    plain: JSON.stringify({ token: connection.token, login: connection.login })
  }
}
/** Reads a decrypted credential row; null when its type or shape is unknown. */
function parseConnection(type: string, plain: string): Connection | null {
  try {
    const value: unknown = JSON.parse(plain)
    if (type === CREDENTIAL_TYPE) return { method: 'app', session: sessionSchema.parse(value) }
    if (type === GH_CLI_TYPE) return { method: 'gh-cli', login: ghCliSchema.parse(value).login }
    if (type === TOKEN_TYPE) return { method: 'token', ...tokenSchema.parse(value) }
  } catch {}
  return null
}
