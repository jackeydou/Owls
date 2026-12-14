import { and, asc, count, desc, eq, gte, isNotNull, lt } from 'drizzle-orm'
import {
  defaultMiniappAppSettings,
  type MiniappAiCall,
  type MiniappAppSettings,
  type MiniappCapability,
  miniappAppSettingsSchema
} from '../../shared/miniapps.js'
import {
  miniappAiCallsTable,
  miniappGrantsTable,
  miniappKvTable,
  miniappSettingsTable,
  miniappShareKeyTable
} from '../app/schema.js'
import type { OwltoStore } from '../app/store.js'

/** Longest storage key. */
export const MINIAPP_KEY_LIMIT = 200
/** Largest stored value, as JSON text. */
export const MINIAPP_VALUE_BYTES = 1_000_000
/** Most keys one app keeps. */
export const MINIAPP_KEY_COUNT = 1_000

/** The one row of `miniapp_share_key`. */
const SHARE_KEY_ROW = 'self'

/** How long the call log keeps a call. */
const CALL_LOG_DAYS = 30

/**
 * Mini apps' saved data, the capabilities the user allowed them, their own settings, and
 * their AI call log, in owlto.db.
 */
export class MiniappStore {
  constructor(
    private readonly db: OwltoStore['db'],
    private readonly now: () => Date = () => new Date()
  ) {}

  get(appId: string, key: string): unknown {
    const row = this.db
      .select({ value: miniappKvTable.value })
      .from(miniappKvTable)
      .where(and(eq(miniappKvTable.appId, appId), eq(miniappKvTable.key, key)))
      .get()
    return row ? (JSON.parse(row.value) as unknown) : null
  }

  /** Saves `value` as JSON. Throws a sentence the app can show when it breaks a limit. */
  set(appId: string, key: string, value: unknown): void {
    const text = JSON.stringify(value ?? null)
    if (Buffer.byteLength(text) > MINIAPP_VALUE_BYTES)
      throw new Error(`A stored value can be at most ${MINIAPP_VALUE_BYTES / 1_000_000} MB.`)
    const exists = this.get(appId, key) !== null
    if (!exists && this.keyCount(appId) >= MINIAPP_KEY_COUNT)
      throw new Error(`An app can keep at most ${MINIAPP_KEY_COUNT} keys.`)
    const row = { appId, key, value: text, updatedAt: this.now().toISOString() }
    this.db
      .insert(miniappKvTable)
      .values(row)
      .onConflictDoUpdate({
        target: [miniappKvTable.appId, miniappKvTable.key],
        set: { value: row.value, updatedAt: row.updatedAt }
      })
      .run()
  }

  delete(appId: string, key: string): void {
    this.db
      .delete(miniappKvTable)
      .where(and(eq(miniappKvTable.appId, appId), eq(miniappKvTable.key, key)))
      .run()
  }

  keys(appId: string): string[] {
    return this.db
      .select({ key: miniappKvTable.key })
      .from(miniappKvTable)
      .where(eq(miniappKvTable.appId, appId))
      .all()
      .map((row) => row.key)
      .sort()
  }

  granted(appId: string, capability: MiniappCapability): boolean {
    return Boolean(
      this.db
        .select({ appId: miniappGrantsTable.appId })
        .from(miniappGrantsTable)
        .where(
          and(eq(miniappGrantsTable.appId, appId), eq(miniappGrantsTable.capability, capability))
        )
        .get()
    )
  }

  /** Everything the user allowed the app, sorted. */
  grants(appId: string): MiniappCapability[] {
    return this.db
      .select({ capability: miniappGrantsTable.capability })
      .from(miniappGrantsTable)
      .where(eq(miniappGrantsTable.appId, appId))
      .all()
      .map((row) => row.capability)
      .sort()
  }

  grant(appId: string, capability: MiniappCapability): void {
    this.db
      .insert(miniappGrantsTable)
      .values({ appId, capability, grantedAt: this.now().toISOString() })
      .onConflictDoNothing()
      .run()
  }

  revoke(appId: string, capability: MiniappCapability): void {
    this.db
      .delete(miniappGrantsTable)
      .where(
        and(eq(miniappGrantsTable.appId, appId), eq(miniappGrantsTable.capability, capability))
      )
      .run()
  }

  /** The app's settings, or the defaults before the user changed any. */
  settings(appId: string): MiniappAppSettings {
    const row = this.db
      .select()
      .from(miniappSettingsTable)
      .where(eq(miniappSettingsTable.appId, appId))
      .get()
    if (!row) return defaultMiniappAppSettings
    let hosts: unknown = []
    try {
      hosts = JSON.parse(row.hosts)
    } catch {}
    const parsed = miniappAppSettingsSchema.safeParse({
      aiProvider: row.aiProvider ?? null,
      aiModel: row.aiModel ?? null,
      perMinute: row.perMinute,
      perDay: row.perDay,
      hosts,
      hotkey: row.hotkey ?? null
    })
    return parsed.success ? parsed.data : defaultMiniappAppSettings
  }

  saveSettings(appId: string, settings: MiniappAppSettings): void {
    const row = {
      appId,
      aiProvider: settings.aiProvider,
      // A model belongs to the chosen agent; following the Apps project keeps none.
      aiModel: settings.aiProvider ? settings.aiModel : null,
      perMinute: settings.perMinute,
      perDay: settings.perDay,
      hosts: JSON.stringify([...new Set(settings.hosts)].sort()),
      hotkey: settings.hotkey,
      updatedAt: this.now().toISOString()
    }
    this.db
      .insert(miniappSettingsTable)
      .values(row)
      .onConflictDoUpdate({ target: miniappSettingsTable.appId, set: row })
      .run()
  }

  /** Every saved hotkey and its app, sorted by app id. */
  hotkeys(): { appId: string; hotkey: string }[] {
    return this.db
      .select({ appId: miniappSettingsTable.appId, hotkey: miniappSettingsTable.hotkey })
      .from(miniappSettingsTable)
      .where(isNotNull(miniappSettingsTable.hotkey))
      .orderBy(asc(miniappSettingsTable.appId))
      .all()
      .flatMap((row) => (row.hotkey ? [{ appId: row.appId, hotkey: row.hotkey }] : []))
  }

  /** Records a finished AI call and drops calls older than the log keeps. */
  recordCall(appId: string, call: MiniappAiCall): void {
    this.db
      .insert(miniappAiCallsTable)
      .values({ ...call, appId })
      .run()
    const cutoff = new Date(this.now().getTime() - CALL_LOG_DAYS * 86_400_000).toISOString()
    this.db.delete(miniappAiCallsTable).where(lt(miniappAiCallsTable.startedAt, cutoff)).run()
  }

  /** How many AI calls the app started in the last `ms` milliseconds. */
  callsSince(appId: string, ms: number): number {
    const since = new Date(this.now().getTime() - ms).toISOString()
    return (
      this.db
        .select({ n: count() })
        .from(miniappAiCallsTable)
        .where(and(eq(miniappAiCallsTable.appId, appId), gte(miniappAiCallsTable.startedAt, since)))
        .get()?.n ?? 0
    )
  }

  /** The app's latest calls, newest first. */
  calls(appId: string, limit: number): MiniappAiCall[] {
    return this.db
      .select()
      .from(miniappAiCallsTable)
      .where(eq(miniappAiCallsTable.appId, appId))
      .orderBy(desc(miniappAiCallsTable.startedAt), desc(miniappAiCallsTable.id))
      .limit(limit)
      .all()
      .map(({ appId: _app, ...call }) => ({ ...call, model: call.model ?? null }))
  }

  /**
   * Removes everything Owlto keeps for the app: its saved data, what the user allowed it, its
   * settings (hotkey and approved hosts with them), and its call log. One transaction, so a
   * failure leaves the app's data whole.
   */
  forget(appId: string): void {
    this.db.transaction((tx) => {
      tx.delete(miniappKvTable).where(eq(miniappKvTable.appId, appId)).run()
      tx.delete(miniappGrantsTable).where(eq(miniappGrantsTable.appId, appId)).run()
      tx.delete(miniappSettingsTable).where(eq(miniappSettingsTable.appId, appId)).run()
      tx.delete(miniappAiCallsTable).where(eq(miniappAiCallsTable.appId, appId)).run()
    })
  }

  /** This Mac's key for signing shared apps, with its private half encrypted; null before one. */
  shareKey(): { publicKey: string; secret: string } | null {
    return (
      this.db
        .select({
          publicKey: miniappShareKeyTable.publicKey,
          secret: miniappShareKeyTable.secret
        })
        .from(miniappShareKeyTable)
        .where(eq(miniappShareKeyTable.id, SHARE_KEY_ROW))
        .get() ?? null
    )
  }

  saveShareKey(key: { publicKey: string; secret: string }): void {
    const row = { id: SHARE_KEY_ROW, ...key, createdAt: this.now().toISOString() }
    this.db
      .insert(miniappShareKeyTable)
      .values(row)
      .onConflictDoUpdate({ target: miniappShareKeyTable.id, set: row })
      .run()
  }

  private keyCount(appId: string): number {
    return (
      this.db
        .select({ n: count() })
        .from(miniappKvTable)
        .where(eq(miniappKvTable.appId, appId))
        .get()?.n ?? 0
    )
  }
}
