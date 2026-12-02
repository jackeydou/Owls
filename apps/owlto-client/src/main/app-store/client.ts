import { OwltoError } from '../app/errors.js'
import { ASC_TOKEN_SECONDS, type AscCredentials, ascToken } from './jwt.js'

export const ASC_API = 'https://api.appstoreconnect.apple.com'
const REQUEST_TIMEOUT_MS = 30_000
const UPLOAD_TIMEOUT_MS = 120_000
/** A token is replaced this long before it expires, so a slow request never carries a stale one. */
const TOKEN_MARGIN_SECONDS = 60

export type AscHttp = typeof fetch
export type AscQuery = Record<string, string | number>

/** One JSON:API resource as App Store Connect sends it. */
export type AscResource = {
  type: string
  id: string
  attributes?: Record<string, unknown>
  relationships?: Record<
    string,
    { data?: { type: string; id: string }[] | { type: string; id: string } | null }
  >
}
export type AscDocument = {
  data: AscResource | AscResource[]
  included?: AscResource[]
  meta?: { paging?: { total?: number } }
}

/** One part of a file upload, as Apple describes it when it reserves the file. */
export type AscUploadOperation = {
  method: string
  url: string
  offset: number
  length: number
  headers: { name: string; value: string }[]
}

/** Apple's first error, as one short line; never the request or the token. */
function appleDetail(body: unknown): string {
  if (!body || typeof body !== 'object' || !('errors' in body)) return ''
  const errors = (body as { errors?: unknown }).errors
  if (!Array.isArray(errors) || !errors[0] || typeof errors[0] !== 'object') return ''
  const first = errors[0] as { title?: unknown; detail?: unknown }
  const text = typeof first.detail === 'string' ? first.detail : first.title
  return typeof text === 'string' ? text.slice(0, 300) : ''
}

/**
 * Calls the App Store Connect API for one account. The key is decrypted by the caller and
 * kept only in this object, which lives no longer than one service call.
 */
export class AscClient {
  private token: { value: string; expires: number } | null = null
  constructor(
    private readonly credentials: AscCredentials,
    private readonly http: AscHttp = fetch,
    private readonly now: () => number = () => Math.floor(Date.now() / 1000)
  ) {}

  private bearer(): string {
    const now = this.now()
    if (!this.token || this.token.expires - TOKEN_MARGIN_SECONDS <= now)
      this.token = { value: ascToken(this.credentials, now), expires: now + ASC_TOKEN_SECONDS }
    return this.token.value
  }

  get(path: string, query: AscQuery = {}): Promise<AscDocument> {
    return this.request('GET', path, query) as Promise<AscDocument>
  }
  async send(method: 'POST' | 'PATCH', path: string, body: unknown): Promise<AscDocument | null> {
    return this.request(method, path, {}, body)
  }
  async delete(path: string): Promise<void> {
    await this.request('DELETE', path, {})
  }

  /**
   * Sends one part of a file to the upload URL Apple handed out. Those URLs carry their own
   * signature, so the request goes without the App Store Connect token.
   */
  async upload(operation: AscUploadOperation, data: Uint8Array): Promise<void> {
    const part = data.slice(operation.offset, operation.offset + operation.length)
    let response: Response
    try {
      response = await this.http(operation.url, {
        method: operation.method,
        headers: Object.fromEntries(operation.headers.map((header) => [header.name, header.value])),
        body: part,
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
      })
    } catch {
      throw new OwltoError('asc_unavailable', '')
    }
    if (!response.ok) throw new OwltoError('asc_request_failed', `Upload HTTP ${response.status}`)
  }

  /**
   * Downloads a report file, such as a gzip sales report. Apple answers 404 when there is no
   * report for the date, which comes back as null.
   */
  async report(path: string, query: AscQuery): Promise<Uint8Array | null> {
    const response = await this.call('GET', path, query, undefined, 'application/a-gzip')
    if (response.status === 404) return null
    if (!response.ok) throw await failure(response)
    return new Uint8Array(await response.arrayBuffer())
  }

  private async request(
    method: string,
    path: string,
    query: AscQuery,
    body?: unknown
  ): Promise<AscDocument | null> {
    const response = await this.call(method, path, query, body, 'application/json')
    if (response.status === 204) return null
    if (!response.ok) throw await failure(response)
    return (await response.json().catch(() => null)) as AscDocument | null
  }

  private async call(
    method: string,
    path: string,
    query: AscQuery,
    body: unknown,
    accept: string
  ): Promise<Response> {
    const url = new URL(path, ASC_API)
    for (const [key, value] of Object.entries(query).sort(([a], [b]) => a.localeCompare(b)))
      url.searchParams.set(key, String(value))
    try {
      return await this.http(url.toString(), {
        method,
        headers: {
          authorization: `Bearer ${this.bearer()}`,
          accept,
          ...(body === undefined ? {} : { 'content-type': 'application/json' })
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      })
    } catch (error) {
      if (error instanceof OwltoError) throw error
      throw new OwltoError('asc_unavailable', '')
    }
  }
}

async function failure(response: Response): Promise<OwltoError> {
  const detail = appleDetail(await response.json().catch(() => null))
  if (response.status === 401) return new OwltoError('asc_auth_failed', detail)
  if (response.status === 403) return new OwltoError('asc_forbidden', detail)
  if (response.status === 429) return new OwltoError('asc_rate_limited', detail)
  return new OwltoError('asc_request_failed', detail || `HTTP ${response.status}`)
}

export const resources = (document: AscDocument): AscResource[] =>
  Array.isArray(document.data) ? document.data : [document.data]
export const relatedIds = (resource: AscResource, name: string): string[] => {
  const data = resource.relationships?.[name]?.data
  if (!data) return []
  return (Array.isArray(data) ? data : [data]).map((item) => item.id)
}
export const text = (resource: AscResource | undefined, name: string): string => {
  const value = resource?.attributes?.[name]
  return typeof value === 'string' ? value : ''
}
