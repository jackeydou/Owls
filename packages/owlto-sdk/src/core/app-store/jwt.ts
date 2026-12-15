import { createPrivateKey, type KeyObject, sign } from 'node:crypto'

/** Apple refuses tokens that live longer than 20 minutes. */
export const ASC_TOKEN_SECONDS = 15 * 60

export type AscCredentials = { issuerId: string; keyId: string; privateKey: string }

const base64url = (value: Buffer | string) => Buffer.from(value).toString('base64url')

/**
 * Reads a .p8 key, or throws when it is not an EC P-256 private key, the only kind App Store
 * Connect issues.
 */
export function ascPrivateKey(pem: string): KeyObject {
  const key = createPrivateKey({ key: pem, format: 'pem' })
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1')
    throw new Error('Not an App Store Connect key.')
  return key
}

/**
 * A team API token: an ES256 JWT signed with the account's key. JWTs want the raw r||s
 * signature, which is what `ieee-p1363` gives instead of DER.
 */
export function ascToken(credentials: AscCredentials, nowSeconds: number): string {
  const header = base64url(JSON.stringify({ alg: 'ES256', kid: credentials.keyId, typ: 'JWT' }))
  const payload = base64url(
    JSON.stringify({
      iss: credentials.issuerId,
      iat: nowSeconds,
      exp: nowSeconds + ASC_TOKEN_SECONDS,
      aud: 'appstoreconnect-v1'
    })
  )
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), {
    key: ascPrivateKey(credentials.privateKey),
    dsaEncoding: 'ieee-p1363'
  })
  return `${header}.${payload}.${base64url(signature)}`
}
