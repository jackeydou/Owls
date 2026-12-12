import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  MINIAPP_SHARE_EXTENSION,
  type MiniappBuild,
  type MiniappShareImport,
  type MiniappShareOpen,
  type MiniappShareProblem,
  miniappIdSchema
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
  type SharedApp,
  type ShareKeyPair,
  shareFingerprint
} from './share.js'
import type { MiniappStore } from './store.js'

export type MiniappSharingDeps = {
  miniapps: Pick<MiniappService, 'build' | 'remove' | 'appsFolder' | 'folder'>
  store: Pick<MiniappStore, 'shareKey' | 'saveShareKey' | 'forget'>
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
  private pending: { token: string; app: SharedApp } | null = null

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
      const text = packShare({ appId: id, authorName: this.deps.authorName(), files, key })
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
    const token = randomUUID()
    this.pending = { token, app }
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
        bytes: app.bytes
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
