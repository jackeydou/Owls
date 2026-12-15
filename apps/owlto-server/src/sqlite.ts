import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'
import type { SqliteClient } from '@owlto/sdk/core/app/store.js'

type Params = SQLInputValue[]

/**
 * The part of better-sqlite3's API that drizzle and OwltoStore use, over Node's built-in
 * `node:sqlite`. better-sqlite3 in this repository is built for Electron's ABI, and the
 * server should install with no native build at all.
 */
export function openNodeSqlite(path: string): SqliteClient {
  const db = new DatabaseSync(path)
  const prepare = (sql: string) => {
    const statement = db.prepare(sql)
    let rows: StatementSync | null = null
    // drizzle reads rows as arrays in column order; joins repeat column names, so objects won't do.
    const raw = () => {
      if (!rows) {
        rows = db.prepare(sql)
        rows.setReturnArrays(true)
      }
      return rows
    }
    return {
      run: (...params: Params) => statement.run(...params),
      get: (...params: Params) => statement.get(...params),
      all: (...params: Params) => statement.all(...params),
      raw: () => ({
        get: (...params: Params) => raw().get(...params),
        all: (...params: Params) => raw().all(...params)
      })
    }
  }
  const client = {
    prepare,
    exec: (sql: string) => {
      db.exec(sql)
      return client
    },
    pragma: (text: string) => {
      db.exec(`PRAGMA ${text}`)
    },
    transaction<A extends unknown[], R>(fn: (...args: A) => R) {
      const run = (...args: A): R => {
        db.exec('BEGIN')
        try {
          const result = fn(...args)
          db.exec('COMMIT')
          return result
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      }
      return Object.assign(run, { deferred: run, immediate: run, exclusive: run })
    },
    close: () => {
      if (db.isOpen) db.close()
    }
  }
  // Only the methods above are ever called (see drizzle's better-sqlite3 session), so
  // better-sqlite3's native addon, which loads on first `new Database`, never loads here.
  return client as unknown as SqliteClient
}
