import {
  ASC_LOCALIZED_FIELDS,
  ASC_PLATFORMS,
  type AscLocalizedField,
  type AscPhasedState,
  type AscPlatform,
  type AscReleaseType,
  type AscSaveVersion,
  type AscVersion,
  type AscVersionDetail,
  type AscVersionLocalization
} from '../../shared/app-store.js'
import { OwltoError } from '../app/errors.js'
import { versionState } from './api.js'
import {
  type AscClient,
  type AscDocument,
  type AscResource,
  relatedIds,
  resources,
  text
} from './client.js'

/** App Store versions: their text, build, review submission, and release. */

/** Most versions the panel lists; Apple has no sort on this list, so more are read and cut. */
const VERSION_LIMIT = 6

const VERSION_FIELDS =
  'platform,versionString,appStoreState,appVersionState,createdDate,releaseType,copyright,build,appStoreVersionPhasedRelease'
const versionQuery = {
  'fields[appStoreVersions]': VERSION_FIELDS,
  include: 'build,appStoreVersionPhasedRelease',
  'fields[builds]': 'version',
  'fields[appStoreVersionPhasedReleases]': 'phasedReleaseState,currentDayNumber'
}

const platform = (value: string): AscPlatform =>
  (ASC_PLATFORMS as readonly string[]).includes(value) ? (value as AscPlatform) : 'IOS'

function releaseType(value: string): AscReleaseType {
  if (value === 'MANUAL') return 'manual'
  if (value === 'SCHEDULED') return 'scheduled'
  return 'after_approval'
}

function phasedState(value: string): AscPhasedState {
  if (value === 'ACTIVE') return 'active'
  if (value === 'PAUSED') return 'paused'
  if (value === 'COMPLETE') return 'complete'
  return 'inactive'
}

function toVersion(version: AscResource, document: AscDocument): AscVersion {
  const included = new Map(
    (document.included ?? []).map((item) => [`${item.type}:${item.id}`, item])
  )
  const buildId = relatedIds(version, 'build')[0]
  const build = buildId ? included.get(`builds:${buildId}`) : undefined
  const phasedId = relatedIds(version, 'appStoreVersionPhasedRelease')[0]
  const phased = phasedId ? included.get(`appStoreVersionPhasedReleases:${phasedId}`) : undefined
  const day = phased?.attributes?.currentDayNumber
  return {
    id: version.id,
    versionString: text(version, 'versionString'),
    platform: platform(text(version, 'platform')),
    state: versionState(text(version, 'appVersionState') || text(version, 'appStoreState')),
    createdAt: text(version, 'createdDate'),
    releaseType: releaseType(text(version, 'releaseType')),
    build: buildId ? { id: buildId, buildNumber: text(build, 'version') } : null,
    phased: phased
      ? {
          id: phased.id,
          state: phasedState(text(phased, 'phasedReleaseState')),
          day: typeof day === 'number' ? day : 0
        }
      : null
  }
}

export async function listVersions(client: AscClient, appId: string): Promise<AscVersion[]> {
  const document = await client.get(`/v1/apps/${encodeURIComponent(appId)}/appStoreVersions`, {
    ...versionQuery,
    limit: 50
  })
  return resources(document)
    .map((version) => toVersion(version, document))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    .slice(0, VERSION_LIMIT)
}

export async function getVersion(
  client: AscClient,
  versionId: string
): Promise<{ version: AscVersion; copyright: string }> {
  const document = await client.get(
    `/v1/appStoreVersions/${encodeURIComponent(versionId)}`,
    versionQuery
  )
  const resource = resources(document)[0]
  if (!resource) throw new OwltoError('asc_request_failed', 'Version not found.')
  return { version: toVersion(resource, document), copyright: text(resource, 'copyright') }
}

export async function versionDetail(
  client: AscClient,
  versionId: string
): Promise<AscVersionDetail> {
  const [{ version, copyright }, document] = await Promise.all([
    getVersion(client, versionId),
    client.get(
      `/v1/appStoreVersions/${encodeURIComponent(versionId)}/appStoreVersionLocalizations`,
      {
        'fields[appStoreVersionLocalizations]': ['locale', ...ASC_LOCALIZED_FIELDS].join(','),
        limit: 50
      }
    )
  ])
  const localizations = resources(document)
    .map(
      (item) =>
        ({
          id: item.id,
          locale: text(item, 'locale'),
          ...Object.fromEntries(ASC_LOCALIZED_FIELDS.map((field) => [field, text(item, field)]))
        }) as AscVersionLocalization
    )
    .sort((a, b) => a.locale.localeCompare(b.locale))
  return { version, copyright, localizations }
}

export async function createVersion(
  client: AscClient,
  appId: string,
  input: { platform: AscPlatform; versionString: string }
): Promise<AscVersion> {
  const created = await client.send('POST', '/v1/appStoreVersions', {
    data: {
      type: 'appStoreVersions',
      attributes: { platform: input.platform, versionString: input.versionString },
      relationships: { app: { data: { type: 'apps', id: appId } } }
    }
  })
  const id = created ? resources(created)[0]?.id : undefined
  if (!id) throw new OwltoError('asc_request_failed', 'Apple sent no version.')
  return (await getVersion(client, id)).version
}

/**
 * Saves the editor's changes: the version's own fields first, then each language. Apple has
 * no transaction, so a failure part way leaves the earlier parts saved; the editor reloads.
 */
export async function saveVersion(client: AscClient, input: AscSaveVersion): Promise<void> {
  const { version } = await getVersion(client, input.versionId)
  const attributes: Record<string, string> = {}
  if (input.copyright !== undefined) attributes.copyright = input.copyright
  if (input.releaseType)
    attributes.releaseType = input.releaseType === 'manual' ? 'MANUAL' : 'AFTER_APPROVAL'
  if (Object.keys(attributes).length || input.buildId)
    await client.send('PATCH', `/v1/appStoreVersions/${encodeURIComponent(version.id)}`, {
      data: {
        type: 'appStoreVersions',
        id: version.id,
        ...(Object.keys(attributes).length ? { attributes } : {}),
        ...(input.buildId
          ? { relationships: { build: { data: { type: 'builds', id: input.buildId } } } }
          : {})
      }
    })
  if (input.phased === true && !version.phased)
    await client.send('POST', '/v1/appStoreVersionPhasedReleases', {
      data: {
        type: 'appStoreVersionPhasedReleases',
        attributes: { phasedReleaseState: 'INACTIVE' },
        relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } } }
      }
    })
  if (input.phased === false && version.phased)
    await client.delete(
      `/v1/appStoreVersionPhasedReleases/${encodeURIComponent(version.phased.id)}`
    )
  for (const localization of input.localizations) {
    const changed = Object.fromEntries(
      ASC_LOCALIZED_FIELDS.filter((field) => localization[field] !== undefined).map(
        (field: AscLocalizedField) => {
          const value = localization[field]?.trim() ?? ''
          // Apple refuses an empty URL but takes null to clear one.
          return [field, value || (field.endsWith('Url') ? null : '')]
        }
      )
    )
    if (!Object.keys(changed).length) continue
    await client.send(
      'PATCH',
      `/v1/appStoreVersionLocalizations/${encodeURIComponent(localization.id)}`,
      {
        data: { type: 'appStoreVersionLocalizations', id: localization.id, attributes: changed }
      }
    )
  }
}

/** Review submissions the app has in these states, newest first. */
async function submissions(
  client: AscClient,
  appId: string,
  states: string[],
  versionPlatform: AscPlatform
): Promise<AscResource[]> {
  const document = await client.get('/v1/reviewSubmissions', {
    'filter[app]': appId,
    'filter[platform]': versionPlatform,
    'filter[state]': states.join(','),
    'fields[reviewSubmissions]': 'state,platform,submittedDate',
    limit: 20
  })
  return resources(document)
}

async function submissionHasVersion(
  client: AscClient,
  submissionId: string,
  versionId: string
): Promise<boolean> {
  const document = await client.get(
    `/v1/reviewSubmissions/${encodeURIComponent(submissionId)}/items`,
    {
      include: 'appStoreVersion',
      'fields[reviewSubmissionItems]': 'state,appStoreVersion',
      limit: 50
    }
  )
  return resources(document).some((item) => relatedIds(item, 'appStoreVersion')[0] === versionId)
}

/**
 * Submits a version for App Store review: reuses the app's draft submission for the platform
 * (Apple allows one), adds the version to it if it isn't there yet, then submits it.
 */
export async function submitForReview(
  client: AscClient,
  appId: string,
  version: AscVersion
): Promise<void> {
  const draft = (await submissions(client, appId, ['READY_FOR_REVIEW'], version.platform))[0]
  let submissionId: string | undefined = draft?.id
  if (!submissionId) {
    const created = await client.send('POST', '/v1/reviewSubmissions', {
      data: {
        type: 'reviewSubmissions',
        attributes: { platform: version.platform },
        relationships: { app: { data: { type: 'apps', id: appId } } }
      }
    })
    submissionId = created ? resources(created)[0]?.id : undefined
    if (!submissionId) throw new OwltoError('asc_request_failed', 'Apple sent no submission.')
  }
  if (!draft || !(await submissionHasVersion(client, submissionId, version.id)))
    await client.send('POST', '/v1/reviewSubmissionItems', {
      data: {
        type: 'reviewSubmissionItems',
        relationships: {
          reviewSubmission: { data: { type: 'reviewSubmissions', id: submissionId } },
          appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } }
        }
      }
    })
  await client.send('PATCH', `/v1/reviewSubmissions/${encodeURIComponent(submissionId)}`, {
    data: { type: 'reviewSubmissions', id: submissionId, attributes: { submitted: true } }
  })
}

/** Takes a version out of review by canceling the submission that holds it. */
export async function cancelReview(
  client: AscClient,
  appId: string,
  version: AscVersion
): Promise<void> {
  const open = await submissions(
    client,
    appId,
    ['WAITING_FOR_REVIEW', 'IN_REVIEW', 'UNRESOLVED_ISSUES'],
    version.platform
  )
  for (const submission of open) {
    if (!(await submissionHasVersion(client, submission.id, version.id))) continue
    await client.send('PATCH', `/v1/reviewSubmissions/${encodeURIComponent(submission.id)}`, {
      data: { type: 'reviewSubmissions', id: submission.id, attributes: { canceled: true } }
    })
    return
  }
  throw new OwltoError('asc_request_failed', 'This version isn’t in review.')
}

/** Releases an approved version that waits for the developer. */
export async function releaseVersion(client: AscClient, versionId: string): Promise<void> {
  await client.send('POST', '/v1/appStoreVersionReleaseRequests', {
    data: {
      type: 'appStoreVersionReleaseRequests',
      relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: versionId } } }
    }
  })
}

export async function setPhasedState(
  client: AscClient,
  phasedId: string,
  state: 'ACTIVE' | 'PAUSED' | 'COMPLETE'
): Promise<void> {
  await client.send('PATCH', `/v1/appStoreVersionPhasedReleases/${encodeURIComponent(phasedId)}`, {
    data: {
      type: 'appStoreVersionPhasedReleases',
      id: phasedId,
      attributes: { phasedReleaseState: state }
    }
  })
}
