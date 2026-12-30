import { eq } from 'drizzle-orm'
import { type Goal, goalSchema } from '../../shared/goals.js'
import { goalsTable } from '../app/schema.js'
import type { OwltoStore } from '../app/store.js'

/** Goal persistence in `owlto.db`. Rows are local, like the channels they belong to. */
export class GoalStore {
  constructor(private readonly store: OwltoStore) {}
  private get db() {
    return this.store.db
  }
  list(): Goal[] {
    return this.db
      .select()
      .from(goalsTable)
      .all()
      .flatMap((row) => {
        // A row an older or newer build wrote in another shape is skipped, not fatal.
        const parsed = goalSchema.safeParse(row.value)
        return parsed.success ? [parsed.data] : []
      })
  }
  put(goal: Goal): Goal {
    const value = goalSchema.parse(goal)
    const row = { channelId: value.channelId, updatedAt: value.updatedAt, value }
    this.db
      .insert(goalsTable)
      .values({ id: value.id, ...row })
      .onConflictDoUpdate({ target: goalsTable.id, set: row })
      .run()
    return value
  }
  remove(id: string): void {
    this.db.delete(goalsTable).where(eq(goalsTable.id, id)).run()
  }
}
