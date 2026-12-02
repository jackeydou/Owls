import { createHash } from 'node:crypto'
import type { AscScreenshot, AscScreenshotSet, AscScreenshotState } from '../../shared/app-store.js'
import { OwltoError } from '../app/errors.js'
import {
  type AscClient,
  type AscResource,
  type AscUploadOperation,
  relatedIds,
  resources,
  text
} from './client.js'

/** Screenshots of one version localization: list, upload (reserve, send parts, commit), delete. */

const THUMBNAIL_WIDTH = 240

function deliveryState(screenshot: AscResource): AscScreenshotState {
  const delivery = screenshot.attributes?.assetDeliveryState as { state?: unknown } | undefined
  switch (delivery?.state) {
    case 'AWAITING_UPLOAD':
      return 'uploading'
    case 'UPLOAD_COMPLETE':
      return 'processing'
    case 'COMPLETE':
      return 'ready'
    default:
      return 'failed'
  }
}

/** Apple's image server renders any size from the asset's template, such as `{w}x{h}bb.{f}`. */
function thumbnail(screenshot: AscResource): string | null {
  const asset = screenshot.attributes?.imageAsset as
    | { templateUrl?: unknown; width?: unknown; height?: unknown }
    | null
    | undefined
  if (!asset || typeof asset.templateUrl !== 'string' || !asset.templateUrl.startsWith('https://'))
    return null
  const width = typeof asset.width === 'number' && asset.width > 0 ? asset.width : 0
  const height = typeof asset.height === 'number' && asset.height > 0 ? asset.height : 0
  const h = width ? Math.round((THUMBNAIL_WIDTH * height) / width) : THUMBNAIL_WIDTH * 2
  return asset.templateUrl
    .replace('{w}', String(THUMBNAIL_WIDTH))
    .replace('{h}', String(h))
    .replace('{f}', 'png')
}

export async function listScreenshotSets(
  client: AscClient,
  localizationId: string
): Promise<AscScreenshotSet[]> {
  const document = await client.get(
    `/v1/appStoreVersionLocalizations/${encodeURIComponent(localizationId)}/appScreenshotSets`,
    {
      include: 'appScreenshots',
      'fields[appScreenshotSets]': 'screenshotDisplayType,appScreenshots',
      'fields[appScreenshots]': 'fileName,imageAsset,assetDeliveryState',
      'limit[appScreenshots]': 10,
      limit: 50
    }
  )
  const shots = new Map(
    (document.included ?? [])
      .filter((item) => item.type === 'appScreenshots')
      .map((item) => [item.id, item])
  )
  return resources(document)
    .map((set) => ({
      id: set.id,
      displayType: text(set, 'screenshotDisplayType'),
      // The relationship keeps Apple's display order.
      screenshots: relatedIds(set, 'appScreenshots')
        .map((id) => shots.get(id))
        .filter((item): item is AscResource => Boolean(item))
        .map(
          (item): AscScreenshot => ({
            id: item.id,
            fileName: text(item, 'fileName'),
            thumbnailUrl: thumbnail(item),
            state: deliveryState(item)
          })
        )
    }))
    .sort((a, b) => a.displayType.localeCompare(b.displayType))
}

function operations(screenshot: AscResource | undefined): AscUploadOperation[] {
  const raw = screenshot?.attributes?.uploadOperations
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const op = item as Record<string, unknown>
    if (
      typeof op.url !== 'string' ||
      !op.url.startsWith('https://') ||
      typeof op.method !== 'string' ||
      typeof op.offset !== 'number' ||
      typeof op.length !== 'number'
    )
      return []
    const headers = Array.isArray(op.requestHeaders)
      ? op.requestHeaders.flatMap((header) =>
          header &&
          typeof header === 'object' &&
          typeof header.name === 'string' &&
          typeof header.value === 'string'
            ? [{ name: header.name, value: header.value }]
            : []
        )
      : []
    return [{ url: op.url, method: op.method, offset: op.offset, length: op.length, headers }]
  })
}

/**
 * Uploads one screenshot into the localization's set for the display type, creating the set
 * when it has none. A reservation left by a failed upload is deleted, so no blank tile stays.
 */
export async function uploadScreenshot(
  client: AscClient,
  input: { localizationId: string; displayType: string; fileName: string; data: Uint8Array }
): Promise<void> {
  const sets = await listScreenshotSets(client, input.localizationId)
  let setId = sets.find((set) => set.displayType === input.displayType)?.id
  if (!setId) {
    const created = await client.send('POST', '/v1/appScreenshotSets', {
      data: {
        type: 'appScreenshotSets',
        attributes: { screenshotDisplayType: input.displayType },
        relationships: {
          appStoreVersionLocalization: {
            data: { type: 'appStoreVersionLocalizations', id: input.localizationId }
          }
        }
      }
    })
    setId = created ? resources(created)[0]?.id : undefined
    if (!setId) throw new OwltoError('asc_request_failed', 'Apple sent no screenshot set.')
  }
  const reserved = await client.send('POST', '/v1/appScreenshots', {
    data: {
      type: 'appScreenshots',
      attributes: { fileName: input.fileName, fileSize: input.data.byteLength },
      relationships: { appScreenshotSet: { data: { type: 'appScreenshotSets', id: setId } } }
    }
  })
  const screenshot = reserved ? resources(reserved)[0] : undefined
  if (!screenshot) throw new OwltoError('asc_request_failed', 'Apple sent no screenshot.')
  try {
    const parts = operations(screenshot)
    if (!parts.length) throw new OwltoError('asc_request_failed', 'Apple sent no upload parts.')
    for (const part of parts) await client.upload(part, input.data)
    await client.send('PATCH', `/v1/appScreenshots/${encodeURIComponent(screenshot.id)}`, {
      data: {
        type: 'appScreenshots',
        id: screenshot.id,
        attributes: {
          uploaded: true,
          sourceFileChecksum: createHash('md5').update(input.data).digest('hex')
        }
      }
    })
  } catch (error) {
    await client.delete(`/v1/appScreenshots/${encodeURIComponent(screenshot.id)}`).catch(() => {})
    throw error
  }
}

export async function deleteScreenshot(client: AscClient, screenshotId: string): Promise<void> {
  await client.delete(`/v1/appScreenshots/${encodeURIComponent(screenshotId)}`)
}
