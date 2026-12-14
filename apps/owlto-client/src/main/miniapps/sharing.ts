import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  MINIAPP_SHARE_EXTENSION,
  type MiniappBuild,
  type MiniappManifest,
  type MiniappShareImport,
  type MiniappShareOpen,
  type MiniappShareProblem,
  type MiniappShareUpdate,
  miniappIdSchema,
  miniappManifestSchema
} from '../../shared/miniapps.js'
import { OwltoError } from '../app/errors.js'
import type { SecretCipher } from '../router/credentials.js'
import type { MiniappService } from './service.js'
import {
  collectShareFiles,
  exportShareKey,
  freeAppId,
  importShareKey,
  installShare,
  MiniappShareError,
  newShareKeyPair,
  packShare,
  readShare,
  readShareSource,
  replaceShare,
  type SharedApp,
  type ShareFile,
  type ShareKeyPair,
  shareDigest,
  shareFingerprint
} from './share.js'
import type { MiniappStore } from './store.js'

export type MiniappSharingDeps = {
  miniapps: Pick<MiniappService, 'build' | 'remove' | 'appsFolder' | 'folder'>
  store: Pick<
    MiniappStore,
    'shareKey' | 'saveShareKey' | 'forget' | 'grants' | 'revoke' | 'settings' | 'saveSettings'
  >
  cipher: SecretCipher
  /** The name the user gave in their profile, signed into what they share. */
  authorName: () => string | null
  /** Drops what this session remembers for an app id, so an imported app starts clean. */
  forgetSession: (appId: string) => void
  now?: () => Date
}

/** A packed app ready to save, or why it was not packed. */
export type MiniappSharePack =
  | { kind: 'ready'; text: string; fileName: string }
  | { kind: 'buildFailed'; build: MiniappBuild }
  | { kind: 'invalid'; problem: MiniappShareProblem }

/**
 * Exports apps as signed shared app files and imports them. The dialogs are the IPC layer's;
 * this holds the key, the checks, and the one app the user is looking at before installing.
 */
export class MiniappSharing {
  /** The app last opened for import; installing takes it, so it installs at most once. */
  private pending: { token: string; app: SharedApp; updates: string | null } | null = null

  constructor(private readonly deps: MiniappSharingDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  /**
   * Builds the app, so only an app that builds is shared, then packs its source signed with
   * this Mac's key.
   */
  async pack(appId: string): Promise<MiniappSharePack> {
    const id = miniappIdSchema.parse(appId)
    const build = await this.deps.miniapps.build(id)
    if (!build.ok) return { kind: 'buildFailed', build }
    try {
      const files = collectShareFiles(this.deps.miniapps.folder(id))
      const key = await this.key()
      const text = packShare({
        appId: id,
        authorName: this.deps.authorName(),
        files,
        key,
        exportedAt: this.now()
      })
      return { kind: 'ready', text, fileName: `${id}.${MINIAPP_SHARE_EXTENSION}` }
    } catch (error) {
      if (error instanceof MiniappShareError) return { kind: 'invalid', problem: error.problem }
      throw error
    }
  }

  /** Checks a shared app file's text and keeps it for `install`; writes nothing. */
  async open(text: string): Promise<MiniappShareOpen> {
    let app: SharedApp
    try {
      app = readShare(text)
    } catch (error) {
      if (error instanceof MiniappShareError) return { kind: 'invalid', problem: error.problem }
      throw error
    }
    const target = this.updateTarget(app)
    let update: MiniappShareUpdate | null = null
    if (target) {
      if (Date.parse(app.exportedAt) <= Date.parse(target.exportedAt))
        return { kind: 'invalid', problem: 'notNewer' }
      update = this.describeUpdate(target.appId, target.digest, app)
    }
    const token = randomUUID()
    this.pending = { token, app, updates: target?.appId ?? null }
    const own = this.deps.store.shareKey()
    return {
      kind: 'ready',
      preview: {
        token,
        name: app.manifest.name,
        appId: this.freeId(app.appId),
        sharedId: app.appId,
        author: { name: app.authorName, fingerprint: shareFingerprint(app.authorKey) },
        mine: own?.publicKey === app.authorKey,
        permissions: app.manifest.permissions,
        hosts: [...(app.manifest.network?.hosts ?? [])].sort(),
        files: app.files.length,
        bytes: app.bytes,
        update
      }
    }
  }

  /**
   * Installs the app opened with `token` under a free id, with nothing Owlto kept for that id
   * before, and builds it. A failed build removes it again.
   */
  async install(token: string): Promise<MiniappShareImport> {
    const pending = this.pending
    if (!pending || pending.token !== token) return { kind: 'expired' }
    this.pending = null
    if (pending.updates) return this.update(pending.updates, pending.app)
    const appId = this.freeId(pending.app.appId)
    // The id is free of a folder, but rows may outlive one deleted by hand: start clean.
    this.deps.store.forget(appId)
    this.deps.forgetSession(appId)
    installShare({
      home: this.deps.miniapps.appsFolder(),
      appId,
      app: pending.app,
      now: this.now()
    })
    const build = await this.deps.miniapps.build(appId)
    if (build.ok) return { kind: 'imported', appId }
    await this.deps.miniapps.remove(appId)
    this.deps.store.forget(appId)
    return { kind: 'buildFailed', build }
  }

  /**
   * Replaces the installed app's files with the newer version and builds it. Its storage,
   * settings, and hotkey stay. Grants for capabilities the new version no longer declares,
   * and approved hosts it no longer lists, are dropped; what it newly declares starts not
   * allowed, so it asks first. A failed build puts the old version back.
   */
  private async update(appId: string, app: SharedApp): Promise<MiniappShareImport> {
    const replaced = replaceShare({
      home: this.deps.miniapps.appsFolder(),
      appId,
      app,
      now: this.now()
    })
    const build = await this.deps.miniapps.build(appId)
    if (!build.ok) {
      replaced.restore()
      // Builds the old version again, so its last build is no longer the failed one.
      await this.deps.miniapps.build(appId)
      return { kind: 'buildFailed', build }
    }
    replaced.commit()
    const declared = new Set<string>(app.manifest.permissions)
    for (const capability of this.deps.store.grants(appId))
      if (!declared.has(capability)) this.deps.store.revoke(appId, capability)
    const hosts = new Set(app.manifest.network?.hosts ?? [])
    const settings = this.deps.store.settings(appId)
    const kept = settings.hosts.filter((host) => hosts.has(host))
    if (kept.length !== settings.hosts.length)
      this.deps.store.saveSettings(appId, { ...settings, hosts: kept })
    return { kind: 'updated', appId }
  }

  /**
   * The installed app this file updates: one imported from a file of the same shared id signed
   * by the same key. One with the shared id as its folder name wins, then the first by id.
   */
  private updateTarget(
    app: SharedApp
  ): { appId: string; exportedAt: string; digest: string } | null {
    const home = this.deps.miniapps.appsFolder()
    if (!existsSync(home)) return null
    const matches = readdirSync(home, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && miniappIdSchema.safeParse(entry.name).success)
      .map((entry) => ({ appId: entry.name, source: readShareSource(join(home, entry.name)) }))
      .filter(
        ({ source }) =>
          source !== null && source.sharedId === app.appId && source.author.key === app.authorKey
      )
      .sort((a, b) => (a.appId < b.appId ? -1 : 1))
    const match = matches.find(({ appId }) => appId === app.appId) ?? matches[0]
    if (!match?.source) return null
    return { appId: match.appId, exportedAt: match.source.exportedAt, digest: match.source.digest }
  }

  /** What an update changes in the installed app `appId`, imported with `digest`. */
  private describeUpdate(appId: string, digest: string, app: SharedApp): MiniappShareUpdate {
    const folder = this.deps.miniapps.folder(appId)
    let current: ShareFile[] = []
    let locallyModified = true
    try {
      current = collectShareFiles(folder)
      locallyModified = shareDigest(current) !== digest
    } catch {
      // A broken folder counts as changed here; the update replaces it whole.
    }
    const old = installedManifest(folder)
    const oldPermissions = new Set<string>(old?.permissions ?? [])
    const oldHosts = new Set(old?.network?.hosts ?? [])
    const before = new Map(current.map((file) => [file.path, file.data]))
    const after = new Map(app.files.map((file) => [file.path, file.data]))
    let added = 0
    let changed = 0
    for (const [path, data] of after) {
      const was = before.get(path)
      if (!was) added++
      else if (!was.equals(data)) changed++
    }
    const removed = [...before.keys()].filter((path) => !after.has(path)).length
    return {
      appId,
      name: old?.name ?? appId,
      addedPermissions: app.manifest.permissions.filter((p) => !oldPermissions.has(p)),
      addedHosts: [...(app.manifest.network?.hosts ?? [])]
        .filter((host) => !oldHosts.has(host))
        .sort(),
      files: { added, changed, removed },
      locallyModified
    }
  }

  private freeId(wanted: string): string {
    const home = this.deps.miniapps.appsFolder()
    return freeAppId(wanted, (id) => existsSync(join(home, id)))
  }

  /** This Mac's signing key, made on first use; the private half is stored only encrypted. */
  private async key(): Promise<ShareKeyPair> {
    const reason = await this.deps.cipher.unavailable()
    if (reason) throw new OwltoError('secure_storage_unavailable', reason)
    const saved = this.deps.store.shareKey()
    if (saved) {
      const opened = await this.deps.cipher.decrypt(saved.secret).catch(() => null)
      if (opened) {
        const pair = importShareKey(opened.plain)
        if (opened.stale)
          this.deps.store.saveShareKey({
            publicKey: pair.publicKey,
            secret: await this.deps.cipher.encrypt(opened.plain)
          })
        return pair
      }
      // The keychain no longer opens it: start a new key. Files shared before still verify.
    }
    const pair = newShareKeyPair()
    this.deps.store.saveShareKey({
      publicKey: pair.publicKey,
      secret: await this.deps.cipher.encrypt(exportShareKey(pair))
    })
    return pair
  }
}

/** The installed app's manifest, or null when it is missing or does not parse. */
function installedManifest(folder: string): MiniappManifest | null {
  try {
    const parsed = miniappManifestSchema.safeParse(
      JSON.parse(readFileSync(join(folder, 'owlto.app.json'), 'utf8'))
    )
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
