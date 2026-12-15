import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SecretCipher } from '@owlto/sdk/core/router/credentials.js'

const PREFIX = 'v1:'
const IV_BYTES = 12
const TAG_BYTES = 16
const KEY_BYTES = 32

/** The key file; readable by this user only, like the SSH keys next to it. */
export function secretKeyPath(dataRoot: string): string {
  return join(dataRoot, 'secret.key')
}

function loadKey(path: string): Buffer {
  if (!existsSync(path)) {
    writeFileSync(path, randomBytes(KEY_BYTES), { mode: 0o600, flag: 'wx' })
  }
  chmodSync(path, 0o600)
  const key = readFileSync(path)
  if (key.length !== KEY_BYTES) throw new Error(`${path} is not a ${KEY_BYTES}-byte key.`)
  return key
}

/**
 * Secrets (agent API keys, GitHub and relay tokens) sealed with AES-256-GCM under a key
 * file in the data root. A server has no keychain; the key file's permissions are what
 * keeps them, as they do for `~/.ssh`.
 */
export function fileKeyCipher(dataRoot: string): SecretCipher {
  const key = loadKey(secretKeyPath(dataRoot))
  return {
    unavailable: async () => null,
    encrypt: async (plain) => {
      const iv = randomBytes(IV_BYTES)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const sealed = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
      return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64')
    },
    decrypt: async (encoded) => {
      if (!encoded.startsWith(PREFIX)) throw new Error('The secret was not sealed on this server.')
      const raw = Buffer.from(encoded.slice(PREFIX.length), 'base64')
      const iv = raw.subarray(0, IV_BYTES)
      const tag = raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES)
      const decipher = createDecipheriv('aes-256-gcm', key, iv)
      decipher.setAuthTag(tag)
      const plain = Buffer.concat([
        decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)),
        decipher.final()
      ]).toString('utf8')
      return { plain, stale: false }
    }
  }
}
