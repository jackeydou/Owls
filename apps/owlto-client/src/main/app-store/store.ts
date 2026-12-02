import { eq } from 'drizzle-orm'
import { ascAccountsTable } from '../app/schema.js'
import type { OwltoStore } from '../app/store.js'

/** One saved account row; `privateKey` is still encrypted. */
export type AscAccountRow = typeof ascAccountsTable.$inferSelect

/** App Store Connect accounts on this Mac. */
export class AscAccountStore {
  constructor(private readonly db: OwltoStore['db']) {}
  all(): AscAccountRow[] {
    return this.db
      .select()
      .from(ascAccountsTable)
      .all()
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  }
  get(id: string): AscAccountRow | null {
    return this.db.select().from(ascAccountsTable).where(eq(ascAccountsTable.id, id)).get() ?? null
  }
  save(row: AscAccountRow): void {
    this.db
      .insert(ascAccountsTable)
      .values(row)
      .onConflictDoUpdate({ target: ascAccountsTable.id, set: row })
      .run()
  }
  remove(id: string): void {
    this.db.delete(ascAccountsTable).where(eq(ascAccountsTable.id, id)).run()
  }
}
