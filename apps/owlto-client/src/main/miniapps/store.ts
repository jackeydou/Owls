import { and, count, eq } from 'drizzle-orm'
import type { MiniappCapability } from '../../shared/miniapps.js'
import { miniappGrantsTable, miniappKvTable } from '../app/schema.js'
import type { OwltoStore } from '../app/store.js'

/** Longest storage key. */
export const MINIAPP_KEY_LIMIT = 200
/** Largest stored value, as JSON text. */
export const MINIAPP_VALUE_BYTES = 1_000_000
/** Most keys one app keeps. */
export const MINIAPP_KEY_COUNT = 1_000

/** Mini apps' saved data and the capabilities the user allowed them, in owlto.db. */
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

  grant(appId: string, capability: MiniappCapability): void {
    this.db
      .insert(miniappGrantsTable)
      .values({ appId, capability, grantedAt: this.now().toISOString() })
      .onConflictDoNothing()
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
