import { createHash } from 'node:crypto'
import type { Project } from '../../shared/app.js'
import type {
  AscAccount,
  AscAddAccount,
  AscApp,
  AscDistribute,
  AscDistributed,
  AscInvite,
  AscOverview,
  AscReply,
  ProjectAppStore
} from '../../shared/app-store.js'
import { OwltoError } from '../app/errors.js'
import type { SecretCipher } from '../router/credentials.js'
import {
  addBuildToGroups,
  externalBuildState,
  inviteTester,
  listApps,
  listBuilds,
  listGroups,
  listReviews,
  listVersions,
  replyToReview,
  setWhatToTest,
  submitForBetaReview
} from './api.js'
import { AscClient, type AscHttp } from './client.js'
import { ascPrivateKey } from './jwt.js'
import type { AscAccountRow, AscAccountStore } from './store.js'

/** The same issuer and key give the same id on every Mac, so synced projects find it. */
export const ascAccountId = (issuerId: string, keyId: string) =>
  createHash('sha256').update(`${issuerId.toLowerCase()}:${keyId}`).digest('hex').slice(0, 16)

const toAccount = (row: AscAccountRow): AscAccount => ({
  id: row.id,
  name: row.name,
  issuerId: row.issuerId,
  keyId: row.keyId,
  appCount: row.appCount,
  addedAt: row.createdAt
})

/**
 * App Store Connect for the right sidebar and Settings. Keys are decrypted only here, for the
 * length of one call, and never leave the main process.
 */
export class AppStoreService {
  constructor(
    private readonly deps: {
      store: AscAccountStore
      cipher: SecretCipher
      projects: () => Project[]
      http?: AscHttp
      now?: () => Date
    }
  ) {}

  accounts(): AscAccount[] {
    return this.deps.store.all().map(toAccount)
  }

  /** Checks the key against Apple before saving it, so a saved account always worked once. */
  async addAccount(input: AscAddAccount): Promise<AscAccount[]> {
    const issuerId = input.issuerId.toLowerCase()
    try {
      ascPrivateKey(input.privateKey)
    } catch {
      throw new OwltoError('asc_invalid_key')
    }
    const reason = await this.deps.cipher.unavailable()
    if (reason) throw new OwltoError('secure_storage_unavailable', reason)
    const credentials = { issuerId, keyId: input.keyId, privateKey: input.privateKey }
    const apps = await listApps(new AscClient(credentials, this.deps.http))
    const id = ascAccountId(issuerId, input.keyId)
    const existing = this.deps.store.get(id)
    this.deps.store.save({
      id,
      name: input.name || existing?.name || input.keyId,
      issuerId,
      keyId: input.keyId,
      privateKey: await this.deps.cipher.encrypt(input.privateKey),
      appCount: apps.length,
      createdAt: existing?.createdAt ?? this.now().toISOString()
    })
    return this.accounts()
  }

  removeAccount(id: string): AscAccount[] {
    this.deps.store.remove(id)
    return this.accounts()
  }

  async apps(accountId: string): Promise<AscApp[]> {
    const apps = await listApps(await this.client(accountId))
    const row = this.deps.store.get(accountId)
    if (row && row.appCount !== apps.length) this.deps.store.save({ ...row, appCount: apps.length })
    return apps
  }

  async overview(projectId: string): Promise<AscOverview> {
    const link = this.link(projectId)
    const client = await this.client(link.accountId)
    const [builds, groups, versions, reviews] = await Promise.all([
      listBuilds(client, link.appId),
      listGroups(client, link.appId),
      listVersions(client, link.appId),
      listReviews(client, link.appId)
    ])
    return {
      projectId,
      app: { id: link.appId, name: link.appName, bundleId: link.bundleId },
      builds,
      groups,
      versions,
      reviews,
      fetchedAt: this.now().toISOString()
    }
  }

  /**
   * Sends a build to beta groups. What to Test goes first, since external testers see it with
   * the build; Beta App Review is asked for only when an external group needs it.
   */
  async distribute(input: AscDistribute): Promise<AscDistributed> {
    const link = this.link(input.projectId)
    const client = await this.client(link.accountId)
    const groups = await listGroups(client, link.appId)
    const chosen = groups.filter((group) => input.groupIds.includes(group.id))
    if (chosen.length !== new Set(input.groupIds).size)
      throw new OwltoError('invalid_request', 'Unknown beta group.')
    if (input.whatToTest) await setWhatToTest(client, input.buildId, input.whatToTest)
    await addBuildToGroups(
      client,
      input.buildId,
      chosen.map((group) => group.id)
    )
    const external = chosen.some((group) => !group.internal)
    if (!external) return { submittedForReview: false }
    const state = await externalBuildState(client, input.buildId)
    if (state !== 'READY_FOR_BETA_SUBMISSION') return { submittedForReview: false }
    await submitForBetaReview(client, input.buildId)
    return { submittedForReview: true }
  }

  async invite(input: AscInvite): Promise<null> {
    const link = this.link(input.projectId)
    await inviteTester(await this.client(link.accountId), input)
    return null
  }

  async reply(input: AscReply): Promise<null> {
    const link = this.link(input.projectId)
    await replyToReview(await this.client(link.accountId), input.reviewId, input.body)
    return null
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  private link(projectId: string): ProjectAppStore {
    const project = this.deps.projects().find((item) => item.id === projectId)
    const link = project?.settings.appStore
    if (!link?.enabled) throw new OwltoError('asc_not_enabled')
    return link
  }

  private async client(accountId: string): Promise<AscClient> {
    const row = this.deps.store.get(accountId)
    if (!row) throw new OwltoError('asc_account_missing')
    let privateKey: string
    try {
      privateKey = (await this.deps.cipher.decrypt(row.privateKey)).plain
    } catch {
      throw new OwltoError('asc_account_missing')
    }
    return new AscClient({ issuerId: row.issuerId, keyId: row.keyId, privateKey }, this.deps.http)
  }
}
