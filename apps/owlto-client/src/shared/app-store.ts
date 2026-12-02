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
  /** Needed for sales reports; the user finds it in App Store Connect under Payments and Financial Reports. */
  vendorNumber: string | null
  addedAt: string
}

export const ascVendorNumberSchema = z
  .string()
  .trim()
  .regex(/^(\d{6,12})?$/)
export const ascSetVendorSchema = z.object({
  accountId: ascAccountIdSchema,
  /** Empty clears it. */
  vendorNumber: ascVendorNumberSchema
})
export type AscSetVendor = z.infer<typeof ascSetVendorSchema>

export type AscApp = { id: string; name: string; bundleId: string }

/** A project's link to one app; saved in project settings, so it syncs with the project. */
export const projectAppStoreSchema = z.object({
  enabled: z.boolean(),
  accountId: ascAccountIdSchema,
  appId: z.string().min(1).max(32),
  appName: z.string().max(200),
  bundleId: z.string().max(200),
  /** System notifications when a build finishes processing, review moves, or a low rating arrives. */
  notify: z.boolean().default(true)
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
  /** Approved and waiting for the developer to release it. */
  | 'awaiting_release'
  | 'pending_release'
  | 'live'
  | 'removed'
  | 'other'
export const ASC_PLATFORMS = ['IOS', 'MAC_OS', 'TV_OS', 'VISION_OS'] as const
export type AscPlatform = (typeof ASC_PLATFORMS)[number]
export type AscReleaseType = 'manual' | 'after_approval' | 'scheduled'
export type AscPhasedState = 'inactive' | 'active' | 'paused' | 'complete'
export type AscPhasedRelease = { id: string; state: AscPhasedState; day: number }
export type AscVersion = {
  id: string
  versionString: string
  platform: AscPlatform
  state: AscVersionState
  createdAt: string
  releaseType: AscReleaseType
  /** The build chosen for this version, by its build number. */
  build: { id: string; buildNumber: string } | null
  /** The 7-day phased release, when the version has one. */
  phased: AscPhasedRelease | null
}
/** States in which Apple lets the version's build and text be changed. */
export const ascVersionEditable = (state: AscVersionState) =>
  state === 'preparing' || state === 'rejected'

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

/** Longest texts Apple accepts on an App Store version localization. */
export const ASC_TEXT_LIMITS = {
  description: 4000,
  keywords: 100,
  whatsNew: 4000,
  promotionalText: 170,
  supportUrl: 255,
  marketingUrl: 255
} as const
export type AscLocalizedField = keyof typeof ASC_TEXT_LIMITS
export const ASC_LOCALIZED_FIELDS = Object.keys(ASC_TEXT_LIMITS) as AscLocalizedField[]

export type AscVersionLocalization = { id: string; locale: string } & Record<
  AscLocalizedField,
  string
>
/** One version with what the editor changes: its text in each language. */
export type AscVersionDetail = {
  version: AscVersion
  copyright: string
  localizations: AscVersionLocalization[]
}

const ascId = z.string().min(1).max(64)

export const ascCreateVersionSchema = ascProjectSchema.extend({
  platform: z.enum(ASC_PLATFORMS),
  versionString: z
    .string()
    .trim()
    .regex(/^\d+(\.\d+){0,2}$/)
})
export type AscCreateVersion = z.infer<typeof ascCreateVersionSchema>

export const ascVersionSchema = ascProjectSchema.extend({ versionId: ascId })
export type AscVersionRef = z.infer<typeof ascVersionSchema>

const localizedText = z.object(
  Object.fromEntries(
    ASC_LOCALIZED_FIELDS.map((field) => [field, z.string().max(ASC_TEXT_LIMITS[field]).optional()])
  ) as Record<AscLocalizedField, z.ZodOptional<z.ZodString>>
)
/** Only the fields the user changed; a missing field stays as it is. */
export const ascSaveVersionSchema = ascVersionSchema.extend({
  buildId: ascId.optional(),
  releaseType: z.enum(['manual', 'after_approval']).optional(),
  phased: z.boolean().optional(),
  copyright: z.string().max(200).optional(),
  localizations: z.array(localizedText.extend({ id: ascId })).max(50)
})
export type AscSaveVersion = z.infer<typeof ascSaveVersionSchema>

export const ASC_VERSION_ACTIONS = [
  'submit',
  'cancel_review',
  'release',
  'pause_phased',
  'resume_phased',
  'complete_phased'
] as const
export type AscVersionAction = (typeof ASC_VERSION_ACTIONS)[number]
export const ascVersionActionSchema = ascVersionSchema.extend({
  action: z.enum(ASC_VERSION_ACTIONS)
})
export type AscVersionActionInput = z.infer<typeof ascVersionActionSchema>

/** Screenshot sizes the editor offers for a new set, by platform. Existing sets show any type. */
export const ASC_SCREENSHOT_TYPES: Record<AscPlatform, string[]> = {
  IOS: [
    'APP_IPHONE_67',
    'APP_IPHONE_65',
    'APP_IPHONE_61',
    'APP_IPHONE_55',
    'APP_IPAD_PRO_3GEN_129',
    'APP_IPAD_PRO_129'
  ],
  MAC_OS: ['APP_DESKTOP'],
  TV_OS: ['APP_APPLE_TV'],
  VISION_OS: ['APP_APPLE_VISION_PRO']
}
/** Most screenshots Apple keeps in one set. */
export const ASC_SCREENSHOT_LIMIT = 10
export const ASC_SCREENSHOT_MAX_BYTES = 30 * 1024 * 1024

export type AscScreenshotState = 'uploading' | 'processing' | 'ready' | 'failed'
export type AscScreenshot = {
  id: string
  fileName: string
  /** A small rendition from Apple's image server, once Apple has processed the file. */
  thumbnailUrl: string | null
  state: AscScreenshotState
}
export type AscScreenshotSet = { id: string; displayType: string; screenshots: AscScreenshot[] }

const displayType = z.string().regex(/^APP_[A-Z0-9_]{2,40}$/)
export const ascScreenshotsSchema = ascProjectSchema.extend({ localizationId: ascId })
export const ascUploadScreenshotSchema = ascScreenshotsSchema.extend({
  displayType,
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/\.(png|jpe?g)$/i),
  data: z
    .instanceof(Uint8Array)
    .refine(
      (data) => data.byteLength > 0 && data.byteLength <= ASC_SCREENSHOT_MAX_BYTES,
      'The file is too large.'
    )
})
export type AscUploadScreenshot = z.infer<typeof ascUploadScreenshotSchema>
export const ascDeleteScreenshotSchema = ascProjectSchema.extend({ screenshotId: ascId })
export type AscDeleteScreenshot = z.infer<typeof ascDeleteScreenshotSchema>

/** How often the app's status is read for notifications, per linked project. */
export const ASC_POLL_MS = 5 * 60_000
/** Days of daily sales reports the panel sums. */
export const ASC_SALES_DAYS = 7

export type AscSalesDay = {
  /** The report date, YYYY-MM-DD, in Apple's Pacific-time reporting day. */
  date: string
  /** False when Apple has no report for the day yet. */
  available: boolean
  /** First-time downloads, net of refunds. */
  downloads: number
  updates: number
  redownloads: number
  /** In-app purchases and subscriptions, in units. */
  purchases: number
}
export type AscSales = {
  projectId: string
  /** Oldest first. */
  days: AscSalesDay[]
  /** Developer proceeds over the days, one entry per currency, largest first. */
  proceeds: { currency: string; amount: number }[]
  fetchedAt: string
}

/** What a status poll found new, sent to the window so the App Store tab can show a dot. */
export type AscChanged = { projectId: string }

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
  createVersion(input: AscCreateVersion): Promise<Reply<AscVersion>>
  version(input: AscVersionRef): Promise<Reply<AscVersionDetail>>
  saveVersion(input: AscSaveVersion): Promise<Reply<AscVersionDetail>>
  versionAction(input: AscVersionActionInput): Promise<Reply<null>>
  screenshots(projectId: string, localizationId: string): Promise<Reply<AscScreenshotSet[]>>
  uploadScreenshot(input: AscUploadScreenshot): Promise<Reply<AscScreenshotSet[]>>
  deleteScreenshot(input: AscDeleteScreenshot): Promise<Reply<null>>
  setVendorNumber(input: AscSetVendor): Promise<Reply<AscAccount[]>>
  sales(projectId: string): Promise<Reply<AscSales>>
  /** A status poll found something new for a project. */
  onChanged(listener: (event: AscChanged) => void): () => void
  /** The user clicked a status notification for a project. */
  onOpen(listener: (event: AscChanged) => void): () => void
}
