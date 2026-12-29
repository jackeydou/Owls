import { z } from 'zod'

/**
 * A small client for the OpenArtifacts HTTP API (`docs/http-api.md` in its repository, a frozen
 * contract). Every `/api/v1` call carries the credential as a bearer header; the device routes
 * carry none. A document's link is always the `url` the server returns, never one built here,
 * because documents are served from another host than the API.
 */

const REQUEST_TIMEOUT_MS = 20_000

/** A 16-character lowercase Crockford base32 id, as the server mints them. */
export const docIdSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-hjkmnp-tv-z]{16}$/, 'A docId is 16 lowercase letters and digits.')
export const threadIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, 'A threadId looks like th_b7q3k9x2m4.')

export type LinkAccess = 'anyone' | 'invited'

const linkAccessSchema = z.enum(['anyone', 'invited'])
const receiptSchema = z.object({
  docId: z.string(),
  url: z.string(),
  version: z.number(),
  linkAccess: linkAccessSchema.optional(),
  manageUrl: z.string().optional()
})
export type PublishReceipt = z.infer<typeof receiptSchema>

const docSchema = z.object({
  docId: z.string(),
  title: z.string(),
  url: z.string(),
  version: z.number().nullable(),
  updatedAt: z.number(),
  linkAccess: linkAccessSchema.optional()
})
const docListSchema = z.object({ docs: z.array(docSchema), cursor: z.string().optional() })
export type DocList = z.infer<typeof docListSchema>

const deviceCodeSchema = z.object({
  device_code: z.string(),
  user_code: z.string(),
  verification_uri: z.string(),
  verification_uri_complete: z.string().optional(),
  expires_in: z.number(),
  interval: z.number()
})
export type DeviceCode = z.infer<typeof deviceCodeSchema>
const deviceTokenSchema = z.object({ access_token: z.string(), token_id: z.string().optional() })

const errorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string().optional(),
    limit: z.string().optional()
  })
})

/** A refusal from the server, or a network failure (`status` 0, `code` "network"). */
export class OpenArtifactsError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The plan limit a `limit_reached` names, such as "privateSharing" or "comments". */
    readonly limit: string | null = null
  ) {
    super(message)
  }
}

export type OpenArtifactsHttp = typeof fetch

export type ThreadAnchor = { exact: string; prefix?: string; suffix?: string }

export class OpenArtifactsClient {
  constructor(
    readonly server: string,
    private readonly credential: string | null,
    private readonly http: OpenArtifactsHttp = fetch,
    /** Names the agent on comment writes, through the `OpenArtifacts-Agent` header. */
    private readonly agent: string | null = null
  ) {}

  /** A copy that names `agent` on the comments it writes. */
  as(agent: string): OpenArtifactsClient {
    return new OpenArtifactsClient(this.server, this.credential, this.http, agent)
  }

  /** True when the address answers as an OpenArtifacts server. */
  async health(): Promise<boolean> {
    try {
      const body = await this.request('GET', '/health', { auth: false })
      return z.object({ ok: z.literal(true) }).safeParse(body).success
    } catch {
      return false
    }
  }

  async deviceCode(label: string): Promise<DeviceCode> {
    return deviceCodeSchema.parse(
      await this.request('POST', '/device/code', { auth: false, body: { label } })
    )
  }

  /** The token once approved; throws the server's RFC 8628 code (`authorization_pending`, …) before. */
  async deviceToken(deviceCode: string): Promise<{ token: string; tokenId: string | null }> {
    const reply = deviceTokenSchema.parse(
      await this.request('POST', '/device/token', {
        auth: false,
        body: { device_code: deviceCode }
      })
    )
    return { token: reply.access_token, tokenId: reply.token_id ?? null }
  }

  async listDocs(limit: number, cursor?: string): Promise<DocList> {
    const query = new URLSearchParams({ limit: String(limit) })
    if (cursor) query.set('cursor', cursor)
    return docListSchema.parse(await this.request('GET', `/api/v1/docs?${query}`))
  }

  /**
   * A new document: invited people only, or anyone with the link. A server without private
   * documents answers the private route 404, and nothing is published then; this never falls
   * back to a public page.
   */
  async publish(input: {
    title: string
    html: string
    access: LinkAccess
  }): Promise<PublishReceipt> {
    const path = input.access === 'invited' ? '/api/v1/private-docs' : '/api/v1/docs'
    return receiptSchema.parse(
      await this.request('POST', path, { body: { title: input.title, html: input.html } })
    )
  }

  /** The next version at the same link; who can open it does not change. */
  async update(docId: string, input: { title?: string; html: string }): Promise<PublishReceipt> {
    return receiptSchema.parse(
      await this.request('PUT', `/api/v1/docs/${encodeURIComponent(docId)}`, { body: input })
    )
  }

  /** The latest stored HTML of a document the credential can read. */
  async html(docId: string): Promise<string> {
    const body = await this.request('GET', `/api/v1/docs/${encodeURIComponent(docId)}/html`, {
      text: true
    })
    return typeof body === 'string' ? body : ''
  }

  async threads(docId: string, state: 'open' | 'resolved' | 'all'): Promise<unknown> {
    return this.request(
      'GET',
      `/api/v1/docs/${encodeURIComponent(docId)}/threads?${new URLSearchParams({ state })}`
    )
  }

  async addThread(docId: string, anchor: ThreadAnchor, body: string): Promise<unknown> {
    return this.request('POST', `/api/v1/docs/${encodeURIComponent(docId)}/threads`, {
      body: { anchor, body },
      agent: true
    })
  }

  async reply(docId: string, threadId: string, body: string): Promise<unknown> {
    return this.request('POST', `${threadPath(docId, threadId)}/comments`, {
      body: { body },
      agent: true
    })
  }

  async resolve(docId: string, threadId: string, version?: number): Promise<unknown> {
    return this.request('POST', `${threadPath(docId, threadId)}/resolve`, {
      body: version === undefined ? {} : { version },
      agent: true
    })
  }

  private async request(
    method: string,
    path: string,
    options: { auth?: boolean; body?: unknown; text?: boolean; agent?: boolean } = {}
  ): Promise<unknown> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (options.auth !== false && this.credential)
      headers.Authorization = `Bearer ${this.credential}`
    // The device routes refuse anything but JSON, a body-less mint included.
    if (options.body !== undefined || method === 'POST')
      headers['Content-Type'] = 'application/json'
    if (options.agent && this.agent) headers['OpenArtifacts-Agent'] = this.agent
    let response: Response
    try {
      response = await this.http(`${this.server}${path}`, {
        method,
        headers,
        body:
          options.body !== undefined
            ? JSON.stringify(options.body)
            : method === 'POST'
              ? '{}'
              : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      })
    } catch {
      throw new OpenArtifactsError(0, 'network', 'The OpenArtifacts server could not be reached.')
    }
    if (response.status === 204) return null
    if (!response.ok) throw await refusal(response)
    if (options.text) return response.text()
    try {
      return await response.json()
    } catch {
      throw new OpenArtifactsError(
        response.status,
        'bad_response',
        'The server did not answer as OpenArtifacts.'
      )
    }
  }
}

function threadPath(docId: string, threadId: string): string {
  return `/api/v1/docs/${encodeURIComponent(docId)}/threads/${encodeURIComponent(threadId)}`
}

async function refusal(response: Response): Promise<OpenArtifactsError> {
  let parsed: z.infer<typeof errorSchema> | null = null
  try {
    const found = errorSchema.safeParse(await response.json())
    if (found.success) parsed = found.data
  } catch {}
  const code = parsed?.error.code ?? (response.status === 404 ? 'not_found' : 'http_error')
  // The server's message is written for people and carries no credential; keep it short.
  const message = (parsed?.error.message ?? `The server answered ${response.status}.`).slice(0, 400)
  return new OpenArtifactsError(response.status, code, message, parsed?.error.limit ?? null)
}
