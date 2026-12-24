import { z } from 'zod'
import { normalizeRelayUrl, type RelayServer } from '../../shared/relay-server.js'
import { OwltoError } from '../app/errors.js'
import { RELAY_PROTOCOL } from './relay.js'

const INFO_TIMEOUT_MS = 10_000
/** `GET /v1/info` as `packages/owlto-relay/src/protocol.ts` (`RelayInfo`) answers it. */
const infoSchema = z.object({
  service: z.literal('owlto-relay'),
  protocol: z.number(),
  name: z.string().max(80).nullable(),
  accounts: z.boolean(),
  push: z.boolean()
})

/**
 * Checks that `text` is an Owlto relay this version speaks to, and reads how it is set up.
 * Thrown failures carry what to fix: the address, the relay's version, or the network.
 */
export async function fetchRelayServer(
  text: string,
  http: typeof fetch = fetch
): Promise<RelayServer> {
  const url = normalizeRelayUrl(text)
  if (!url)
    throw new OwltoError(
      'remote_relay_invalid',
      'Enter the relay address, such as owlto-relay.example.workers.dev.'
    )
  let body: unknown
  try {
    const response = await http(`${url.replace(/^ws/, 'http')}/v1/info`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(INFO_TIMEOUT_MS)
    })
    if (!response.ok)
      throw new OwltoError(
        'remote_relay_invalid',
        `No Owlto relay answers at this address (${response.status}).`
      )
    body = await response.json().catch(() => null)
  } catch (error) {
    if (error instanceof OwltoError) throw error
    throw new OwltoError('remote_unreachable', 'Owlto could not reach this relay.')
  }
  const info = infoSchema.safeParse(body)
  if (!info.success)
    throw new OwltoError(
      'remote_relay_invalid',
      'The server at this address is not an Owlto relay.'
    )
  if (info.data.protocol !== RELAY_PROTOCOL)
    throw new OwltoError(
      'remote_relay_invalid',
      'This relay runs another version. Update the relay or Owlto, then try again.'
    )
  return {
    url,
    name: info.data.name?.trim() || null,
    accounts: info.data.accounts,
    push: info.data.push
  }
}
