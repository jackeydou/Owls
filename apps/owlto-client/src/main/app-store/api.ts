import {
  ASC_BUILD_LIMIT,
  ASC_REVIEW_LIMIT,
  type AscApp,
  type AscBetaGroup,
  type AscBuild,
  type AscBuildBeta,
  type AscBuildProcessing,
  type AscReview,
  type AscVersion,
  type AscVersionState
} from '../../shared/app-store.js'
import { type AscClient, type AscResource, relatedIds, resources, text } from './client.js'

/** The App Store Connect calls the panel needs, mapped to Owlto's own shapes. */

const byNewest =
  <T>(at: (item: T) => string) =>
  (a: T, b: T) =>
    at(b).localeCompare(at(a))

export async function listApps(client: AscClient): Promise<AscApp[]> {
  const document = await client.get('/v1/apps', {
    'fields[apps]': 'name,bundleId',
    limit: 200
  })
  return resources(document)
    .map((app) => ({ id: app.id, name: text(app, 'name'), bundleId: text(app, 'bundleId') }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

export function buildBeta(state: string): AscBuildBeta {
  switch (state) {
    case 'PROCESSING':
      return 'processing'
    case 'MISSING_EXPORT_COMPLIANCE':
    case 'IN_EXPORT_COMPLIANCE_REVIEW':
      return 'missing_compliance'
    case 'READY_FOR_BETA_TESTING':
    case 'IN_BETA_TESTING':
    case 'READY_FOR_BETA_SUBMISSION':
      return 'ready'
    case 'WAITING_FOR_BETA_REVIEW':
    case 'IN_BETA_REVIEW':
      return 'in_beta_review'
    case 'BETA_APPROVED':
      return 'beta_approved'
    case 'BETA_REJECTED':
      return 'beta_rejected'
    case 'EXPIRED':
      return 'expired'
    default:
      return 'other'
  }
}

function processing(state: string): AscBuildProcessing {
  if (state === 'VALID') return 'valid'
  if (state === 'FAILED') return 'failed'
  if (state === 'INVALID') return 'invalid'
  return 'processing'
}

export async function listBuilds(client: AscClient, appId: string): Promise<AscBuild[]> {
  const document = await client.get('/v1/builds', {
    'filter[app]': appId,
    sort: '-uploadedDate',
    limit: ASC_BUILD_LIMIT,
    include: 'preReleaseVersion,buildBetaDetail,betaBuildLocalizations,betaGroups',
    'fields[builds]':
      'version,uploadedDate,processingState,expired,preReleaseVersion,buildBetaDetail,betaBuildLocalizations,betaGroups',
    'fields[preReleaseVersions]': 'version',
    'fields[buildBetaDetails]': 'internalBuildState,externalBuildState',
    'fields[betaBuildLocalizations]': 'whatsNew,locale',
    'limit[betaGroups]': 50,
    'limit[betaBuildLocalizations]': 10
  })
  const included = new Map(
    (document.included ?? []).map((item) => [`${item.type}:${item.id}`, item])
  )
  const find = (type: string, id: string | undefined): AscResource | undefined =>
    id ? included.get(`${type}:${id}`) : undefined
  return resources(document).map((build) => {
    const version = find('preReleaseVersions', relatedIds(build, 'preReleaseVersion')[0])
    const detail = find('buildBetaDetails', relatedIds(build, 'buildBetaDetail')[0])
    const localizations = relatedIds(build, 'betaBuildLocalizations')
      .map((id) => find('betaBuildLocalizations', id))
      .filter((item): item is AscResource => Boolean(item))
      .sort((a, b) => text(a, 'locale').localeCompare(text(b, 'locale')))
    const expired = build.attributes?.expired === true
    return {
      id: build.id,
      version: text(version, 'version'),
      buildNumber: text(build, 'version'),
      uploadedAt: text(build, 'uploadedDate'),
      processing: processing(text(build, 'processingState')),
      internal: expired ? 'expired' : buildBeta(text(detail, 'internalBuildState')),
      external: expired ? 'expired' : buildBeta(text(detail, 'externalBuildState')),
      whatToTest: text(localizations[0], 'whatsNew'),
      groupIds: relatedIds(build, 'betaGroups').sort()
    }
  })
}

export async function listGroups(client: AscClient, appId: string): Promise<AscBetaGroup[]> {
  const document = await client.get(`/v1/apps/${encodeURIComponent(appId)}/betaGroups`, {
    'fields[betaGroups]': 'name,isInternalGroup,publicLinkEnabled',
    limit: 50
  })
  const groups = resources(document)
  // Apple sends no tester count on a group; each group's paging total is the count.
  const counts = await Promise.all(
    groups.map(async (group) => {
      const testers = await client.get(
        `/v1/betaGroups/${encodeURIComponent(group.id)}/betaTesters`,
        { 'fields[betaTesters]': 'email', limit: 1 }
      )
      return testers.meta?.paging?.total ?? resources(testers).length
    })
  )
  return groups
    .map((group, index) => ({
      id: group.id,
      name: text(group, 'name'),
      internal: group.attributes?.isInternalGroup === true,
      testers: counts[index] ?? 0,
      publicLink: group.attributes?.publicLinkEnabled === true
    }))
    .sort((a, b) => Number(b.internal) - Number(a.internal) || a.name.localeCompare(b.name))
}

export function versionState(state: string): AscVersionState {
  switch (state) {
    case 'PREPARE_FOR_SUBMISSION':
    case 'DEVELOPER_REJECTED':
      return 'preparing'
    case 'WAITING_FOR_REVIEW':
    case 'READY_FOR_REVIEW':
      return 'waiting_for_review'
    case 'IN_REVIEW':
      return 'in_review'
    case 'REJECTED':
    case 'METADATA_REJECTED':
    case 'INVALID_BINARY':
      return 'rejected'
    case 'ACCEPTED':
    case 'PENDING_DEVELOPER_RELEASE':
    case 'PENDING_APPLE_RELEASE':
    case 'PROCESSING_FOR_DISTRIBUTION':
      return 'pending_release'
    case 'READY_FOR_SALE':
    case 'READY_FOR_DISTRIBUTION':
      return 'live'
    case 'REMOVED_FROM_SALE':
    case 'DEVELOPER_REMOVED_FROM_SALE':
    case 'REPLACED_WITH_NEW_VERSION':
      return 'removed'
    default:
      return 'other'
  }
}

export async function listVersions(client: AscClient, appId: string): Promise<AscVersion[]> {
  const document = await client.get(`/v1/apps/${encodeURIComponent(appId)}/appStoreVersions`, {
    'fields[appStoreVersions]': 'versionString,appStoreState,appVersionState,createdDate',
    limit: 5
  })
  return resources(document)
    .map((version) => ({
      id: version.id,
      versionString: text(version, 'versionString'),
      state: versionState(text(version, 'appVersionState') || text(version, 'appStoreState')),
      createdAt: text(version, 'createdDate')
    }))
    .sort(byNewest((version) => version.createdAt))
}

export async function listReviews(client: AscClient, appId: string): Promise<AscReview[]> {
  const document = await client.get(`/v1/apps/${encodeURIComponent(appId)}/customerReviews`, {
    sort: '-createdDate',
    limit: ASC_REVIEW_LIMIT,
    include: 'response',
    'fields[customerReviews]': 'rating,title,body,reviewerNickname,createdDate,territory,response',
    'fields[customerReviewResponses]': 'responseBody,state'
  })
  const responses = new Map(
    (document.included ?? [])
      .filter((item) => item.type === 'customerReviewResponses')
      .map((item) => [item.id, item])
  )
  return resources(document)
    .map((review) => {
      const response = responses.get(relatedIds(review, 'response')[0] ?? '')
      const rating = review.attributes?.rating
      return {
        id: review.id,
        rating: typeof rating === 'number' ? Math.min(5, Math.max(1, Math.round(rating))) : 0,
        title: text(review, 'title'),
        body: text(review, 'body'),
        reviewer: text(review, 'reviewerNickname'),
        territory: text(review, 'territory'),
        createdAt: text(review, 'createdDate'),
        response: response
          ? {
              body: text(response, 'responseBody'),
              pending: text(response, 'state') === 'PENDING_PUBLISH'
            }
          : null
      }
    })
    .sort(byNewest((review) => review.createdAt))
}

/** The build's raw external state, which says whether Beta App Review must be asked for. */
export async function externalBuildState(client: AscClient, buildId: string): Promise<string> {
  const document = await client.get(`/v1/builds/${encodeURIComponent(buildId)}/buildBetaDetail`, {
    'fields[buildBetaDetails]': 'externalBuildState'
  })
  return text(resources(document)[0], 'externalBuildState')
}

/** Sets What to Test on the build's first localization, creating one when it has none. */
export async function setWhatToTest(
  client: AscClient,
  buildId: string,
  whatToTest: string
): Promise<void> {
  const document = await client.get(
    `/v1/builds/${encodeURIComponent(buildId)}/betaBuildLocalizations`,
    { 'fields[betaBuildLocalizations]': 'locale', limit: 10 }
  )
  const existing = resources(document).sort((a, b) =>
    text(a, 'locale').localeCompare(text(b, 'locale'))
  )[0]
  if (existing) {
    await client.send('PATCH', `/v1/betaBuildLocalizations/${encodeURIComponent(existing.id)}`, {
      data: {
        type: 'betaBuildLocalizations',
        id: existing.id,
        attributes: { whatsNew: whatToTest }
      }
    })
    return
  }
  await client.send('POST', '/v1/betaBuildLocalizations', {
    data: {
      type: 'betaBuildLocalizations',
      attributes: { locale: 'en-US', whatsNew: whatToTest },
      relationships: { build: { data: { type: 'builds', id: buildId } } }
    }
  })
}

export async function addBuildToGroups(
  client: AscClient,
  buildId: string,
  groupIds: string[]
): Promise<void> {
  await client.send('POST', `/v1/builds/${encodeURIComponent(buildId)}/relationships/betaGroups`, {
    data: groupIds.map((id) => ({ type: 'betaGroups', id }))
  })
}

export async function submitForBetaReview(client: AscClient, buildId: string): Promise<void> {
  await client.send('POST', '/v1/betaAppReviewSubmissions', {
    data: {
      type: 'betaAppReviewSubmissions',
      relationships: { build: { data: { type: 'builds', id: buildId } } }
    }
  })
}

export async function inviteTester(
  client: AscClient,
  input: { groupId: string; email: string; firstName: string; lastName: string }
): Promise<void> {
  await client.send('POST', '/v1/betaTesters', {
    data: {
      type: 'betaTesters',
      attributes: {
        email: input.email,
        ...(input.firstName ? { firstName: input.firstName } : {}),
        ...(input.lastName ? { lastName: input.lastName } : {})
      },
      relationships: { betaGroups: { data: [{ type: 'betaGroups', id: input.groupId }] } }
    }
  })
}

/** Posts a public reply; Apple replaces the review's earlier reply, if any. */
export async function replyToReview(
  client: AscClient,
  reviewId: string,
  body: string
): Promise<void> {
  await client.send('POST', '/v1/customerReviewResponses', {
    data: {
      type: 'customerReviewResponses',
      attributes: { responseBody: body },
      relationships: { review: { data: { type: 'customerReviews', id: reviewId } } }
    }
  })
}
