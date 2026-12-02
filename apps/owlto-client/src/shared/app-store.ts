import { z } from 'zod'
import type { Reply } from './app.js'

/**
 * App Store Connect: Apple accounts (team API keys) the user adds once in Settings, and the
 * one app each project links to. Private keys stay in the main process; nothing here holds one
 * except the add-account request.
 */

/** Where the user creates a team API key. */
export const ASC_KEYS_URL = 'https://appstoreconnect.apple.com/access/integrations/api'
/** Most builds the panel lists. */
export const ASC_BUILD_LIMIT = 10
/** Most customer reviews the panel lists at once. */
export const ASC_REVIEW_LIMIT = 20
/** Longest What to Test text Apple accepts. */
export const ASC_WHAT_TO_TEST_LIMIT = 4000
/** Longest public reply to a customer review Apple accepts. */
export const ASC_REPLY_LIMIT = 5970

export const ascAccountIdSchema = z.string().regex(/^[a-f0-9]{16}$/)

export const ascAddAccountSchema = z.object({
  /** What the user calls the account, such as the team's name; the Key ID when left empty. */
  name: z.string().trim().max(60),
  issuerId: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F-]{36}$/),
  keyId: z
    .string()
    .trim()
    .regex(/^[A-Z0-9]{10}$/),
  /** The .p8 file's text, read by the renderer from a file the user picked or dropped. */
  privateKey: z.string().min(100).max(4000)
})
export type AscAddAccount = z.infer<typeof ascAddAccountSchema>

/** A saved Apple account, as the renderer sees it: never the key itself. */
export type AscAccount = {
  id: string
  /** The team's name when Apple tells it, otherwise the Key ID. */
  name: string
  issuerId: string
  keyId: string
  appCount: number
  addedAt: string
}

export type AscApp = { id: string; name: string; bundleId: string }

/** A project's link to one app; saved in project settings, so it syncs with the project. */
export const projectAppStoreSchema = z.object({
  enabled: z.boolean(),
  accountId: ascAccountIdSchema,
  appId: z.string().min(1).max(32),
  appName: z.string().max(200),
  bundleId: z.string().max(200)
})
export type ProjectAppStore = z.infer<typeof projectAppStoreSchema>

export const ascProjectSchema = z.object({ projectId: z.string().min(1).max(100) })

export type AscBuildProcessing = 'processing' | 'failed' | 'invalid' | 'valid'
/** Where a build stands in TestFlight, simplified from Apple's beta states. */
export type AscBuildBeta =
  | 'processing'
  | 'missing_compliance'
  | 'ready'
  | 'in_beta_review'
  | 'beta_approved'
  | 'beta_rejected'
  | 'expired'
  | 'other'
export type AscBuild = {
  id: string
  version: string
  buildNumber: string
  uploadedAt: string
  processing: AscBuildProcessing
  /** Internal testing state. */
  internal: AscBuildBeta
  /** External testing state. */
  external: AscBuildBeta
  /** The current What to Test text, from its first localization. */
  whatToTest: string
  /** The beta groups this build is in, by id. */
  groupIds: string[]
}

export type AscBetaGroup = {
  id: string
  name: string
  internal: boolean
  testers: number
  publicLink: boolean
}

/** An App Store version and where its review stands, simplified from Apple's states. */
export type AscVersionState =
  | 'preparing'
  | 'waiting_for_review'
  | 'in_review'
  | 'rejected'
  | 'pending_release'
  | 'live'
  | 'removed'
  | 'other'
export type AscVersion = {
  id: string
  versionString: string
  state: AscVersionState
  createdAt: string
}

export type AscReview = {
  id: string
  rating: number
  title: string
  body: string
  reviewer: string
  territory: string
  createdAt: string
  response: { body: string; pending: boolean } | null
}

/** What the right sidebar shows for one project's app, read in one go. */
export type AscOverview = {
  projectId: string
  app: AscApp
  builds: AscBuild[]
  groups: AscBetaGroup[]
  versions: AscVersion[]
  reviews: AscReview[]
  fetchedAt: string
}

export const ascDistributeSchema = ascProjectSchema.extend({
  buildId: z.string().min(1).max(64),
  groupIds: z.array(z.string().min(1).max(64)).min(1).max(50),
  whatToTest: z.string().trim().max(ASC_WHAT_TO_TEST_LIMIT)
})
export type AscDistribute = z.infer<typeof ascDistributeSchema>
/** What a distribution did, so the panel can say whether Beta review was asked for. */
export type AscDistributed = { submittedForReview: boolean }

export const ascInviteSchema = ascProjectSchema.extend({
  groupId: z.string().min(1).max(64),
  email: z.email().max(200),
  firstName: z.string().trim().max(100),
  lastName: z.string().trim().max(100)
})
export type AscInvite = z.infer<typeof ascInviteSchema>

export const ascReplySchema = ascProjectSchema.extend({
  reviewId: z.string().min(1).max(64),
  body: z.string().trim().min(1).max(ASC_REPLY_LIMIT)
})
export type AscReply = z.infer<typeof ascReplySchema>

export const ascAppsSchema = z.object({ accountId: ascAccountIdSchema })

/** `window.owlto.appStore`. */
export interface AppStoreAPI {
  accounts(): Promise<Reply<AscAccount[]>>
  addAccount(input: AscAddAccount): Promise<Reply<AscAccount[]>>
  removeAccount(accountId: string): Promise<Reply<AscAccount[]>>
  apps(accountId: string): Promise<Reply<AscApp[]>>
  overview(projectId: string): Promise<Reply<AscOverview>>
  distribute(input: AscDistribute): Promise<Reply<AscDistributed>>
  invite(input: AscInvite): Promise<Reply<null>>
  reply(input: AscReply): Promise<Reply<null>>
}
