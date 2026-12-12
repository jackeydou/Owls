import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
  randomUUID,
  sign,
  verify
} from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { z } from 'zod'
import {
  MINIAPP_ID_MAX_LENGTH,
  type MiniappManifest,
  type MiniappShareProblem,
  miniappIdSchema,
  miniappManifestSchema
} from '../../shared/miniapps.js'
import { INLINE_ASSETS } from './builder.js'

/**
 * Sharing mini apps between users as one signed file (`.owltoapp`). Only source travels: the
 * manifest and the files under `src/`, never the build output, which the receiving Mac makes
 * again with its own esbuild and runtime. Apps have no npm dependencies, so nothing else is
 * fetched or run to build one. The file is JSON, not an archive, so there is nothing to
 * unpack outside the app's folder.
 *
 * The author's Ed25519 key signs the app id, the author's name, and a digest of every file;
 * the receiver checks the digest and the signature before showing the app, so a changed byte
 * anywhere on the way is refused. A signature says who made the app, not that it is safe:
 * an imported app starts with nothing allowed, like a new one.
 */

export const SHARE_FORMAT = 1
/** Most bytes of source one shared app may carry, and the largest file Owlto reads. */
export const SHARE_SOURCE_LIMIT = 5 * 1024 * 1024
export const SHARE_FILE_LIMIT = 8 * 1024 * 1024
/** Most files one shared app may carry. */
export const SHARE_FILE_COUNT = 300
const SIGNED_PREFIX = 'owlto-app-share-v1'
const MANIFEST = 'owlto.app.json'
const ENTRY = 'src/main.tsx'
/** Source files an app may share under `src/`: code, styles, data, and the assets it imports. */
const SOURCE_EXTENSIONS = new Set([
  '.css',
  '.js',
  '.json',
  '.jsx',
  '.md',
  '.mjs',
  '.ts',
  '.tsx',
  '.txt',
  ...INLINE_ASSETS
])
/** One path segment: no leading dot, so no hidden files and no `..`. */
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/
const MAX_DEPTH = 8
const KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/

/** A refusal the user is told about by its `problem`. */
export class MiniappShareError extends Error {
  constructor(readonly problem: MiniappShareProblem) {
    super(`Shared app refused: ${problem}`)
  }
}

/**
 * Whether `path` may be in a shared app: `owlto.app.json`, or a source file under `src/` with
 * a known extension, without hidden or parent segments.
 */
export function sharePathAllowed(path: string): boolean {
  if (path === MANIFEST) return true
  if (path.length > 300) return false
  const parts = path.split('/')
  if (parts[0] !== 'src' || parts.length < 2 || parts.length > MAX_DEPTH) return false
  if (!parts.every((part) => SEGMENT.test(part))) return false
  return SOURCE_EXTENSIONS.has(extname(path).toLowerCase())
}

export type ShareFile = { path: string; data: Buffer }

/** `sha256:` and the hash of each file's path and hash, in path order. */
export function shareDigest(files: ShareFile[]): string {
  const lines = [...files]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((file) => `${file.path}\0${createHash('sha256').update(file.data).digest('hex')}\n`)
  return `sha256:${createHash('sha256').update(lines.join('')).digest('hex')}`
}

const signedBytes = (appId: string, authorName: string | null, digest: string) =>
  Buffer.from(JSON.stringify([SIGNED_PREFIX, appId, authorName, digest]), 'utf8')

/** An Ed25519 key pair; the public half as 32 raw bytes in base64url. */
export type ShareKeyPair = { privateKey: KeyObject; publicKey: string }

export function newShareKeyPair(): ShareKeyPair {
  const { privateKey } = generateKeyPairSync('ed25519')
  return { privateKey, publicKey: rawPublicKey(privateKey) }
}
export function exportShareKey(pair: ShareKeyPair): string {
  return pair.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64')
}
export function importShareKey(der: string): ShareKeyPair {
  const privateKey = createPrivateKey({
    key: Buffer.from(der, 'base64'),
    format: 'der',
    type: 'pkcs8'
  })
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('Not an Ed25519 key.')
  return { privateKey, publicKey: rawPublicKey(privateKey) }
}
function rawPublicKey(privateKey: KeyObject): string {
  const jwk = createPublicKey(privateKey).export({ format: 'jwk' })
  if (typeof jwk.x !== 'string') throw new Error('Not an Ed25519 key.')
  return jwk.x
}

/** A short form of a public key for people to compare: 16 hex digits in groups of four. */
export function shareFingerprint(publicKey: string): string {
  const hex = createHash('sha256')
    .update(Buffer.from(publicKey, 'base64url'))
    .digest('hex')
    .slice(0, 16)
    .toUpperCase()
  return hex.match(/.{4}/g)?.join(' ') ?? hex
}

/**
 * The files of the app in `appDir` that a shared copy carries: its manifest and the allowed
 * files under `src/`, sorted. Hidden files, links, and anything else are left out.
 */
export function collectShareFiles(appDir: string): ShareFile[] {
  const files: ShareFile[] = []
  let bytes = 0
  const add = (path: string) => {
    const full = join(appDir, path)
    const stat = lstatSync(full)
    if (!stat.isFile()) return
    if (files.length >= SHARE_FILE_COUNT) throw new MiniappShareError('tooLarge')
    bytes += stat.size
    if (bytes > SHARE_SOURCE_LIMIT) throw new MiniappShareError('tooLarge')
    files.push({ path, data: readFileSync(full) })
  }
  const walk = (relative: string, depth: number) => {
    if (depth > MAX_DEPTH) return
    for (const entry of readdirSync(join(appDir, relative), { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : 1
    )) {
      const path = `${relative}/${entry.name}`
      if (!SEGMENT.test(entry.name) || entry.isSymbolicLink()) continue
      if (entry.isDirectory()) walk(path, depth + 1)
      else if (entry.isFile() && sharePathAllowed(path)) add(path)
    }
  }
  if (!existsSync(join(appDir, MANIFEST))) throw new MiniappShareError('missingEntry')
  add(MANIFEST)
  if (existsSync(join(appDir, 'src')) && lstatSync(join(appDir, 'src')).isDirectory())
    walk('src', 2)
  if (!files.some((file) => file.path === ENTRY)) throw new MiniappShareError('missingEntry')
  return files.sort((a, b) => (a.path < b.path ? -1 : 1))
}

/** A shared app file's text: the app's files, signed by `key` as `authorName`. */
export function packShare(input: {
  appId: string
  authorName: string | null
  files: ShareFile[]
  key: ShareKeyPair
}): string {
  const appId = miniappIdSchema.parse(input.appId)
  const digest = shareDigest(input.files)
  const signature = sign(null, signedBytes(appId, input.authorName, digest), input.key.privateKey)
  const files: Record<string, string> = {}
  for (const file of [...input.files].sort((a, b) => (a.path < b.path ? -1 : 1)))
    files[file.path] = file.data.toString('base64')
  return `${JSON.stringify(
    {
      format: SHARE_FORMAT,
      app: { id: appId },
      author: { name: input.authorName, key: input.key.publicKey },
      files,
      digest,
      signature: signature.toString('base64url')
    },
    null,
    2
  )}\n`
}

const shareSchema = z.object({
  format: z.literal(SHARE_FORMAT),
  app: z.object({ id: miniappIdSchema }),
  author: z.object({
    name: z.string().max(80).nullable(),
    key: z.string().regex(KEY_PATTERN)
  }),
  files: z.record(z.string(), z.string()),
  digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/)
})

/** A shared app that passed every check. */
export type SharedApp = {
  appId: string
  authorName: string | null
  authorKey: string
  digest: string
  files: ShareFile[]
  manifest: MiniappManifest
  bytes: number
}

/**
 * Reads a shared app file and checks it all before anything is written: the format, every
 * path against the allowed source files, the size limits, the digest, the author's signature,
 * and the manifest. Throws `MiniappShareError` with the first problem found.
 */
export function readShare(text: string): SharedApp {
  if (Buffer.byteLength(text, 'utf8') > SHARE_FILE_LIMIT) throw new MiniappShareError('tooLarge')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new MiniappShareError('notShare')
  }
  const parsed = shareSchema.safeParse(raw)
  if (!parsed.success) throw new MiniappShareError('notShare')
  const share = parsed.data
  const entries = Object.entries(share.files)
  if (entries.length > SHARE_FILE_COUNT) throw new MiniappShareError('tooLarge')
  const files: ShareFile[] = []
  let bytes = 0
  for (const [path, encoded] of entries) {
    if (!sharePathAllowed(path)) throw new MiniappShareError('badPath')
    const data = Buffer.from(encoded, 'base64')
    // Only the exact encoding counts, so the bytes checked are the bytes the text carries.
    if (data.toString('base64') !== encoded) throw new MiniappShareError('notShare')
    bytes += data.length
    if (bytes > SHARE_SOURCE_LIMIT) throw new MiniappShareError('tooLarge')
    files.push({ path, data })
  }
  if (shareDigest(files) !== share.digest) throw new MiniappShareError('tampered')
  const signed = signedBytes(share.app.id, share.author.name, share.digest)
  let valid = false
  try {
    const key = createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: share.author.key },
      format: 'jwk'
    })
    valid = verify(null, signed, key, Buffer.from(share.signature, 'base64url'))
  } catch {
    valid = false
  }
  if (!valid) throw new MiniappShareError('badSignature')
  const manifestFile = files.find((file) => file.path === MANIFEST)
  if (!manifestFile || !files.some((file) => file.path === ENTRY))
    throw new MiniappShareError('missingEntry')
  let manifest: MiniappManifest
  try {
    manifest = miniappManifestSchema.parse(JSON.parse(manifestFile.data.toString('utf8')))
  } catch {
    throw new MiniappShareError('badManifest')
  }
  return {
    appId: share.app.id,
    authorName: share.author.name,
    authorKey: share.author.key,
    digest: share.digest,
    files: files.sort((a, b) => (a.path < b.path ? -1 : 1)),
    manifest,
    bytes
  }
}

/** `wanted`, or the first of `wanted-2`, `wanted-3`, … that `taken` says is free. */
export function freeAppId(wanted: string, taken: (id: string) => boolean): string {
  if (!taken(wanted)) return wanted
  for (let n = 2; ; n++) {
    const suffix = `-${n}`
    const base = wanted.slice(0, MINIAPP_ID_MAX_LENGTH - suffix.length).replace(/-+$/, '')
    const id = `${base}${suffix}`
    if (!taken(id)) return id
  }
}

/** Where an imported app came from, kept in its folder beside the build output. */
export type ShareSource = {
  format: typeof SHARE_FORMAT
  sharedId: string
  digest: string
  author: { name: string | null; key: string }
  importedAt: string
}

/**
 * Writes a checked app into `home` as `appId`: first into a hidden folder the app list skips,
 * then renamed into place, so a half-written app never shows. Refuses an id that is taken.
 */
export function installShare(input: {
  home: string
  appId: string
  app: SharedApp
  now: Date
}): string {
  const appId = miniappIdSchema.parse(input.appId)
  const target = join(input.home, appId)
  if (existsSync(target)) throw new Error(`An app with the id "${appId}" already exists.`)
  mkdirSync(input.home, { recursive: true })
  const staging = join(input.home, `.import-${randomUUID()}`)
  try {
    for (const file of input.app.files) {
      if (!sharePathAllowed(file.path)) throw new MiniappShareError('badPath')
      const full = join(staging, file.path)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, file.data)
    }
    const source: ShareSource = {
      format: SHARE_FORMAT,
      sharedId: input.app.appId,
      digest: input.app.digest,
      author: { name: input.app.authorName, key: input.app.authorKey },
      importedAt: input.now.toISOString()
    }
    mkdirSync(join(staging, '.owlto'), { recursive: true })
    writeFileSync(join(staging, '.owlto', 'source.json'), `${JSON.stringify(source, null, 2)}\n`)
    renameSync(staging, target)
  } catch (error) {
    rmSync(staging, { recursive: true, force: true })
    throw error
  }
  return target
}
