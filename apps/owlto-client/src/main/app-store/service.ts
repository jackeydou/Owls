import { createHash } from 'node:crypto'
import type { Project } from '../../shared/app.js'
import type {
  AscAccount,
  AscAddAccount,
  AscApp,
  AscBuild,
  AscCreateVersion,
  AscDeleteScreenshot,
  AscDistribute,
  AscDistributed,
  AscInvite,
  AscOverview,
  AscReply,
  AscReview,
  AscSales,
  AscSaveVersion,
  AscScreenshotSet,
  AscSetVendor,
  AscUploadScreenshot,
  AscVersion,
  AscVersionActionInput,
  AscVersionDetail,
  AscVersionRef,
  ProjectAppStore
} from '../../shared/app-store.js'
import { ASC_SALES_DAYS } from '../../shared/app-store.js'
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
  replyToReview,
  setWhatToTest,
  submitForBetaReview
} from './api.js'
import {
  type AscSalesRow,
  appSku,
  dailySalesReport,
  reportDates,
  sumSalesDay
} from './api-sales.js'
import { deleteScreenshot, listScreenshotSets, uploadScreenshot } from './api-screenshots.js'
import {
  cancelReview,
  createVersion,
  getVersion,
  listVersions,
  releaseVersion,
  saveVersion,
  setPhasedState,
  submitForReview,
  versionDetail
} from './api-versions.js'
import { AscClient, type AscHttp } from './client.js'
import { ascPrivateKey } from './jwt.js'
import type { AscAccountRow, AscAccountStore } from './store.js'

export type AscStatus = {
  app: ProjectAppStore
  builds: AscBuild[]
  versions: AscVersion[]
  reviews: AscReview[]
}

/** The same issuer and key give the same id on every Mac, so synced projects find it. */
export const ascAccountId = (issuerId: string, keyId: string) =>
  createHash('sha256').update(`${issuerId.toLowerCase()}:${keyId}`).digest('hex').slice(0, 16)

const toAccount = (row: AscAccountRow): AscAccount => ({
  id: row.id,
  name: row.name,
  issuerId: row.issuerId,
  keyId: row.keyId,
  appCount: row.appCount,
  vendorNumber: row.vendorNumber,
  addedAt: row.createdAt
})

/**
 * App Store Connect for the right sidebar and Settings. Keys are decrypted only here, for the
 * length of one call, and never leave the main process.
 */
export class AppStoreService {
  /** Daily reports never change once Apple has them, so each is read once per run. */
  private readonly reports = new Map<string, AscSalesRow[]>()
  private readonly skus = new Map<string, string>()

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
      vendorNumber: existing?.vendorNumber ?? null,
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

  async createVersion(input: AscCreateVersion): Promise<AscVersion> {
    const link = this.link(input.projectId)
    return createVersion(await this.client(link.accountId), link.appId, input)
  }

  async version(input: AscVersionRef): Promise<AscVersionDetail> {
    const link = this.link(input.projectId)
    return versionDetail(await this.client(link.accountId), input.versionId)
  }

  async saveVersion(input: AscSaveVersion): Promise<AscVersionDetail> {
    const link = this.link(input.projectId)
    const client = await this.client(link.accountId)
    await saveVersion(client, input)
    return versionDetail(client, input.versionId)
  }

  /** One review or release step; each is confirmed in the panel before it gets here. */
  async versionAction(input: AscVersionActionInput): Promise<null> {
    const link = this.link(input.projectId)
    const client = await this.client(link.accountId)
    const { version } = await getVersion(client, input.versionId)
    const phasedId = () => {
      if (!version.phased) throw new OwltoError('invalid_request', 'No phased release.')
      return version.phased.id
    }
    switch (input.action) {
      case 'submit':
        if (!version.build) throw new OwltoError('invalid_request', 'Choose a build first.')
        await submitForReview(client, link.appId, version)
        break
      case 'cancel_review':
        await cancelReview(client, link.appId, version)
        break
      case 'release':
        await releaseVersion(client, version.id)
        break
      case 'pause_phased':
        await setPhasedState(client, phasedId(), 'PAUSED')
        break
      case 'resume_phased':
        await setPhasedState(client, phasedId(), 'ACTIVE')
        break
      case 'complete_phased':
        await setPhasedState(client, phasedId(), 'COMPLETE')
        break
    }
    return null
  }

  async screenshots(projectId: string, localizationId: string): Promise<AscScreenshotSet[]> {
    const link = this.link(projectId)
    return listScreenshotSets(await this.client(link.accountId), localizationId)
  }

  async uploadScreenshot(input: AscUploadScreenshot): Promise<AscScreenshotSet[]> {
    const link = this.link(input.projectId)
    const client = await this.client(link.accountId)
    await uploadScreenshot(client, input)
    return listScreenshotSets(client, input.localizationId)
  }

  async deleteScreenshot(input: AscDeleteScreenshot): Promise<null> {
    const link = this.link(input.projectId)
    await deleteScreenshot(await this.client(link.accountId), input.screenshotId)
    return null
  }

  setVendorNumber(input: AscSetVendor): AscAccount[] {
    const row = this.deps.store.get(input.accountId)
    if (!row) throw new OwltoError('asc_account_missing')
    this.deps.store.save({ ...row, vendorNumber: input.vendorNumber || null })
    return this.accounts()
  }

  /** The last week of daily sales for the project's app, from the account's sales reports. */
  async sales(projectId: string): Promise<AscSales> {
    const link = this.link(projectId)
    const row = this.deps.store.get(link.accountId)
    if (!row) throw new OwltoError('asc_account_missing')
    if (!row.vendorNumber) throw new OwltoError('asc_vendor_missing')
    const vendor = row.vendorNumber
    const client = await this.client(link.accountId)
    const skuKey = `${link.accountId}:${link.appId}`
    const sku = this.skus.get(skuKey) ?? (await appSku(client, link.appId))
    this.skus.set(skuKey, sku)
    const dates = reportDates(this.now(), ASC_SALES_DAYS)
    const reports = await Promise.all(
      dates.map(async (date) => {
        const key = `${vendor}:${date}`
        const cached = this.reports.get(key)
        if (cached) return cached
        const rows = await dailySalesReport(client, vendor, date)
        if (rows) this.reports.set(key, rows)
        return rows
      })
    )
    const proceeds = new Map<string, number>()
    const days = dates.map((date, index) =>
      sumSalesDay(date, reports[index] ?? null, { id: link.appId, sku }, proceeds)
    )
    return {
      projectId,
      days,
      proceeds: [...proceeds]
        .map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }))
        .filter((item) => item.amount !== 0)
        .sort((a, b) => b.amount - a.amount || a.currency.localeCompare(b.currency)),
      fetchedAt: this.now().toISOString()
    }
  }

  /** The projects a status poll reads: linked, on, and asking for notifications. */
  watchedProjects(): Project[] {
    return this.deps
      .projects()
      .filter((project) => project.settings.appStore?.enabled && project.settings.appStore.notify)
  }

  /** What a status poll compares: builds, versions, and reviews, without the tester counts. */
  async status(projectId: string): Promise<AscStatus> {
    const link = this.link(projectId)
    const client = await this.client(link.accountId)
    const [builds, versions, reviews] = await Promise.all([
      listBuilds(client, link.appId),
      listVersions(client, link.appId),
      listReviews(client, link.appId)
    ])
    return { app: link, builds, versions, reviews }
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
