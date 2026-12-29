/**
 * The part of a SQLite client the engine uses. better-sqlite3 (the Electron app) and the
 * server's `node:sqlite` adapter both provide it. Statements use positional `?` parameters.
 */
export interface WorkflowDatabase {
  exec(sql: string): unknown
  prepare(sql: string): {
    // `unknown` (not SqlValue) so better-sqlite3's statement types fit; callers pass SqlValue.
    run(...params: unknown[]): unknown
    get(...params: unknown[]): unknown
    all(...params: unknown[]): unknown[]
  }
}

export type SqlValue = string | number | null

/**
 * The schema, one entry per version. The database is the engine's own file, never
 * `owlto.db`, so it keeps its version in `PRAGMA user_version` instead of Drizzle's journal.
 * Entries are append-only: never edit one that shipped.
 */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE workflows (
    name TEXT PRIMARY KEY,
    description TEXT NOT NULL,
    version INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE workflow_versions (
    name TEXT NOT NULL,
    version INTEGER NOT NULL,
    language TEXT NOT NULL,
    source TEXT NOT NULL,
    hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (name, version)
  );
  CREATE TABLE instances (
    id TEXT PRIMARY KEY,
    workflow TEXT NOT NULL,
    version INTEGER NOT NULL,
    params TEXT NOT NULL,
    owner TEXT,
    status TEXT NOT NULL,
    output TEXT,
    error TEXT,
    wake_at INTEGER,
    waiting_for TEXT,
    runs INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE INDEX instances_status ON instances (status, wake_at);
  CREATE INDEX instances_workflow ON instances (workflow, created_at);
  CREATE TABLE steps (
    instance_id TEXT NOT NULL,
    key TEXT NOT NULL,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    count INTEGER NOT NULL,
    status TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    output TEXT,
    error TEXT,
    wake_at INTEGER,
    seq INTEGER NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    PRIMARY KEY (instance_id, key)
  );
  CREATE TABLE events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    instance_id TEXT NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL,
    consumed_by TEXT
  );
  CREATE INDEX events_instance ON events (instance_id, type, consumed_by);
  CREATE TABLE logs (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    instance_id TEXT NOT NULL,
    run INTEGER NOT NULL,
    level TEXT NOT NULL,
    text TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX logs_instance ON logs (instance_id, seq);
  `,
  // Inputs as JSON Schema, from the script's zod schemas: a version's `static params`, and a
  // waiting `waitForEvent` step's event type and payload schema.
  `
  ALTER TABLE workflow_versions ADD COLUMN params_schema TEXT;
  ALTER TABLE steps ADD COLUMN event_type TEXT;
  ALTER TABLE steps ADD COLUMN input_schema TEXT;
  `
]

/** Brings the database to the newest schema; refuses one a newer Owlto wrote. */
export function migrateWorkflowDatabase(db: WorkflowDatabase): void {
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined
  const current = row?.user_version ?? 0
  if (current > MIGRATIONS.length)
    throw new Error(
      `The workflows database is from a newer Owlto (schema ${current}, this build knows ${MIGRATIONS.length}).`
    )
  for (let version = current; version < MIGRATIONS.length; version++) {
    db.exec('BEGIN')
    try {
      db.exec(MIGRATIONS[version])
      db.exec(`PRAGMA user_version = ${version + 1}`)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
}

/** Runs `work` in one transaction. */
export function transaction<T>(db: WorkflowDatabase, work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
