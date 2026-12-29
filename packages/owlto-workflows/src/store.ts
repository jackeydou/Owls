import type { SqlValue, WorkflowDatabase } from './database.js'
import type {
  InstanceStatus,
  InstanceSummary,
  JsonSchema,
  LogLevel,
  LogLine,
  StepRecord,
  StepStatus,
  StepType,
  WorkflowDefinition,
  WorkflowErrorInfo,
  WorkflowLanguage,
  WorkflowSource
} from './types.js'

/** A JSON column: SQL NULL means undefined, so a stored `null` stays null. */
export const toJson = (value: unknown): string | null =>
  value === undefined ? null : JSON.stringify(value)
export const fromJson = (text: string | null): unknown =>
  text === null ? undefined : JSON.parse(text)
const errorOf = (text: string | null): WorkflowErrorInfo | null =>
  text === null ? null : (JSON.parse(text) as WorkflowErrorInfo)
const isoOf = (ms: number | null): string | null =>
  ms === null ? null : new Date(ms).toISOString()

type WorkflowRow = {
  name: string
  description: string
  version: number
  created_at: string
  updated_at: string
  language: string
  source: string
  hash: string
  params_schema: string | null
}
export type InstanceRow = {
  id: string
  workflow: string
  version: number
  params: string
  owner: string | null
  status: InstanceStatus
  output: string | null
  error: string | null
  wake_at: number | null
  waiting_for: string | null
  runs: number
  created_at: string
  updated_at: string
  finished_at: string | null
}
export type StepRow = {
  instance_id: string
  key: string
  type: StepType
  name: string
  count: number
  status: StepStatus
  attempts: number
  output: string | null
  error: string | null
  wake_at: number | null
  seq: number
  started_at: string
  finished_at: string | null
  event_type: string | null
  input_schema: string | null
}

/** Keeps this many log lines per instance; older ones are dropped as new ones come. */
export const LOG_LINES_KEPT = 500

/** Rows of the workflows database. Every method is one statement or one transaction. */
export class WorkflowStore {
  private readonly db: WorkflowDatabase
  private readonly now: () => number

  constructor(db: WorkflowDatabase, now: () => number) {
    this.db = db
    this.now = now
  }

  private iso(): string {
    return new Date(this.now()).toISOString()
  }
  private run(sql: string, ...params: SqlValue[]) {
    this.db.prepare(sql).run(...params)
  }
  private get<T>(sql: string, ...params: SqlValue[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined
  }
  private all<T>(sql: string, ...params: SqlValue[]): T[] {
    return this.db.prepare(sql).all(...params) as T[]
  }

  // Workflows

  private latest(name: string): WorkflowRow | undefined {
    return this.get<WorkflowRow>(
      `SELECT w.name, w.description, w.version, w.created_at, w.updated_at, v.language, v.source, v.hash, v.params_schema
       FROM workflows w JOIN workflow_versions v ON v.name = w.name AND v.version = w.version
       WHERE w.name = ?`,
      name
    )
  }
  workflow(name: string): WorkflowSource | null {
    const row = this.latest(name)
    return row
      ? {
          ...definitionOf(row),
          source: row.source,
          paramsSchema: row.params_schema ? (JSON.parse(row.params_schema) as JsonSchema) : null
        }
      : null
  }
  workflows(): WorkflowDefinition[] {
    return this.all<WorkflowRow>(
      `SELECT w.name, w.description, w.version, w.created_at, w.updated_at, v.language, v.source, v.hash
       FROM workflows w JOIN workflow_versions v ON v.name = w.name AND v.version = w.version
       ORDER BY w.name`
    ).map(definitionOf)
  }
  version(
    name: string,
    version: number
  ): { language: WorkflowLanguage; source: string; hash: string } | null {
    const row = this.get<{ language: WorkflowLanguage; source: string; hash: string }>(
      'SELECT language, source, hash FROM workflow_versions WHERE name = ? AND version = ?',
      name,
      version
    )
    return row ?? null
  }
  /** Saves the source as the workflow's newest version; the same source keeps the version. */
  saveWorkflow(input: {
    name: string
    description: string
    language: WorkflowLanguage
    source: string
    hash: string
    paramsSchema: JsonSchema | null
  }): WorkflowDefinition {
    const at = this.iso()
    const current = this.latest(input.name)
    if (!current) {
      this.run(
        'INSERT INTO workflows (name, description, version, created_at, updated_at) VALUES (?, ?, 1, ?, ?)',
        input.name,
        input.description,
        at,
        at
      )
      this.insertVersion(input, 1, at)
    } else if (current.hash !== input.hash) {
      const next = this.get<{ version: number }>(
        'SELECT MAX(version) AS version FROM workflow_versions WHERE name = ?',
        input.name
      )
      const version = (next?.version ?? 0) + 1
      this.insertVersion(input, version, at)
      this.run(
        'UPDATE workflows SET description = ?, version = ?, updated_at = ? WHERE name = ?',
        input.description,
        version,
        at,
        input.name
      )
    } else if (current.description !== input.description) {
      this.run(
        'UPDATE workflows SET description = ?, updated_at = ? WHERE name = ?',
        input.description,
        at,
        input.name
      )
    }
    return definitionOf(this.latest(input.name) as WorkflowRow)
  }
  private insertVersion(
    input: {
      name: string
      language: WorkflowLanguage
      source: string
      hash: string
      paramsSchema: JsonSchema | null
    },
    version: number,
    at: string
  ) {
    this.run(
      'INSERT INTO workflow_versions (name, version, language, source, hash, created_at, params_schema) VALUES (?, ?, ?, ?, ?, ?, ?)',
      input.name,
      version,
      input.language,
      input.source,
      input.hash,
      at,
      input.paramsSchema ? JSON.stringify(input.paramsSchema) : null
    )
  }
  /** Removes the workflow, its versions, and every instance of it. */
  deleteWorkflow(name: string): void {
    for (const { id } of this.all<{ id: string }>(
      'SELECT id FROM instances WHERE workflow = ?',
      name
    ))
      this.deleteInstance(id)
    this.run('DELETE FROM workflow_versions WHERE name = ?', name)
    this.run('DELETE FROM workflows WHERE name = ?', name)
  }

  // Instances

  instanceRow(id: string): InstanceRow | null {
    return this.get<InstanceRow>('SELECT * FROM instances WHERE id = ?', id) ?? null
  }
  instance(id: string): InstanceSummary | null {
    const row = this.instanceRow(id)
    return row ? summaryOf(row) : null
  }
  instances(filter: { workflow?: string; ownerPrefix?: string; limit: number }): InstanceSummary[] {
    const where: string[] = []
    const params: SqlValue[] = []
    if (filter.workflow !== undefined) {
      where.push('workflow = ?')
      params.push(filter.workflow)
    }
    if (filter.ownerPrefix !== undefined) {
      where.push('substr(owner, 1, ?) = ?')
      params.push(filter.ownerPrefix.length, filter.ownerPrefix)
    }
    return this.all<InstanceRow>(
      `SELECT * FROM instances ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY created_at DESC, id DESC LIMIT ?`,
      ...params,
      filter.limit
    ).map(summaryOf)
  }
  createInstance(input: {
    id: string
    workflow: string
    version: number
    params: unknown
    owner: string | null
  }): void {
    const at = this.iso()
    this.run(
      `INSERT INTO instances (id, workflow, version, params, owner, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'queued', ?, ?)`,
      input.id,
      input.workflow,
      input.version,
      JSON.stringify(input.params ?? null),
      input.owner,
      at,
      at
    )
  }
  /** Sets the status and the fields given; `finished` statuses also stamp finished_at. */
  setStatus(
    id: string,
    status: InstanceStatus,
    fields: {
      output?: string | null
      error?: WorkflowErrorInfo | null
      wakeAt?: number | null
      waitingFor?: string[] | null
    } = {}
  ): void {
    const sets = ['status = ?', 'updated_at = ?']
    const params: SqlValue[] = [status, this.iso()]
    if ('output' in fields) {
      sets.push('output = ?')
      params.push(fields.output ?? null)
    }
    if ('error' in fields) {
      sets.push('error = ?')
      params.push(fields.error ? JSON.stringify(fields.error) : null)
    }
    if ('wakeAt' in fields) {
      sets.push('wake_at = ?')
      params.push(fields.wakeAt ?? null)
    }
    if ('waitingFor' in fields) {
      sets.push('waiting_for = ?')
      params.push(fields.waitingFor?.length ? JSON.stringify(fields.waitingFor) : null)
    }
    sets.push('finished_at = ?')
    params.push(
      status === 'complete' || status === 'errored' || status === 'terminated' ? this.iso() : null
    )
    this.run(`UPDATE instances SET ${sets.join(', ')} WHERE id = ?`, ...params, id)
  }
  /** Counts one more start of `run` and returns its number. */
  beginRun(id: string): number {
    this.run(
      "UPDATE instances SET runs = runs + 1, status = 'running', wake_at = NULL, waiting_for = NULL, updated_at = ? WHERE id = ?",
      this.iso(),
      id
    )
    return this.instanceRow(id)?.runs ?? 0
  }
  /** Instances in `status`, oldest change first. */
  withStatus(status: InstanceStatus): InstanceRow[] {
    return this.all<InstanceRow>(
      'SELECT * FROM instances WHERE status = ? ORDER BY updated_at, id',
      status
    )
  }
  /** The earliest time a waiting instance wakes, or null when none will on its own. */
  nextWake(): number | null {
    const row = this.get<{ at: number | null }>(
      "SELECT MIN(wake_at) AS at FROM instances WHERE status = 'waiting' AND wake_at IS NOT NULL"
    )
    return row?.at ?? null
  }
  dueWaiting(now: number): string[] {
    return this.all<{ id: string }>(
      "SELECT id FROM instances WHERE status = 'waiting' AND wake_at IS NOT NULL AND wake_at <= ?",
      now
    ).map((row) => row.id)
  }
  /** Clears what a restart starts over: steps, logs, and which events steps took. */
  resetInstance(id: string): void {
    this.run('DELETE FROM steps WHERE instance_id = ?', id)
    this.run('DELETE FROM logs WHERE instance_id = ?', id)
    this.run('UPDATE events SET consumed_by = NULL WHERE instance_id = ?', id)
    this.run(
      "UPDATE instances SET status = 'queued', output = NULL, error = NULL, wake_at = NULL, waiting_for = NULL, finished_at = NULL, updated_at = ? WHERE id = ?",
      this.iso(),
      id
    )
  }
  deleteInstance(id: string): void {
    this.run('DELETE FROM steps WHERE instance_id = ?', id)
    this.run('DELETE FROM logs WHERE instance_id = ?', id)
    this.run('DELETE FROM events WHERE instance_id = ?', id)
    this.run('DELETE FROM instances WHERE id = ?', id)
  }

  // Steps

  step(instanceId: string, key: string): StepRow | null {
    return (
      this.get<StepRow>('SELECT * FROM steps WHERE instance_id = ? AND key = ?', instanceId, key) ??
      null
    )
  }
  /** The payload schemas of the instance's waits for this event type, now waiting. */
  waitingSchemas(instanceId: string, eventType: string): JsonSchema[] {
    return this.all<{ input_schema: string }>(
      `SELECT input_schema FROM steps
       WHERE instance_id = ? AND type = 'waitForEvent' AND status = 'waiting' AND event_type = ? AND input_schema IS NOT NULL`,
      instanceId,
      eventType
    ).map((row) => JSON.parse(row.input_schema) as JsonSchema)
  }
  steps(instanceId: string): StepRecord[] {
    return this.all<StepRow>(
      'SELECT * FROM steps WHERE instance_id = ? ORDER BY seq',
      instanceId
    ).map(stepOf)
  }
  /** Inserts the step, or updates the fields given on the one already there. */
  putStep(
    instanceId: string,
    step: { key: string; type: StepType; name: string; count: number },
    fields: {
      status: StepStatus
      attempts?: number
      output?: string | null
      error?: WorkflowErrorInfo | null
      wakeAt?: number | null
      /** Kept from the first write: what a `waitForEvent` step takes. */
      input?: { eventType: string; schema: JsonSchema | null }
    }
  ): void {
    const at = this.iso()
    const finished = fields.status === 'complete' || fields.status === 'errored' ? at : null
    const existing = this.step(instanceId, step.key)
    if (!existing) {
      const seq = this.get<{ seq: number | null }>(
        'SELECT MAX(seq) AS seq FROM steps WHERE instance_id = ?',
        instanceId
      )
      this.run(
        `INSERT INTO steps (instance_id, key, type, name, count, status, attempts, output, error, wake_at, seq, started_at, finished_at, event_type, input_schema)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        instanceId,
        step.key,
        step.type,
        step.name,
        step.count,
        fields.status,
        fields.attempts ?? 0,
        fields.output ?? null,
        fields.error ? JSON.stringify(fields.error) : null,
        fields.wakeAt ?? null,
        (seq?.seq ?? 0) + 1,
        at,
        finished,
        fields.input?.eventType ?? null,
        fields.input?.schema ? JSON.stringify(fields.input.schema) : null
      )
      return
    }
    this.run(
      `UPDATE steps SET status = ?, attempts = ?, output = ?, error = ?, wake_at = ?, finished_at = ?
       WHERE instance_id = ? AND key = ?`,
      fields.status,
      fields.attempts ?? existing.attempts,
      'output' in fields ? (fields.output ?? null) : existing.output,
      'error' in fields ? (fields.error ? JSON.stringify(fields.error) : null) : existing.error,
      'wakeAt' in fields ? (fields.wakeAt ?? null) : existing.wake_at,
      finished,
      instanceId,
      step.key
    )
  }

  // Events

  addEvent(instanceId: string, type: string, payload: unknown): void {
    this.run(
      'INSERT INTO events (instance_id, type, payload, created_at) VALUES (?, ?, ?, ?)',
      instanceId,
      type,
      JSON.stringify(payload ?? null),
      this.iso()
    )
  }
  hasEvent(instanceId: string, type: string): boolean {
    return Boolean(
      this.get(
        'SELECT 1 AS found FROM events WHERE instance_id = ? AND type = ? AND consumed_by IS NULL LIMIT 1',
        instanceId,
        type
      )
    )
  }
  /** Marks the oldest unread event of `type` as read by `stepKey` and returns it. */
  takeEvent(
    instanceId: string,
    type: string,
    stepKey: string
  ): { payload: unknown; createdAt: string } | null {
    const row = this.get<{ seq: number; payload: string; created_at: string }>(
      'SELECT seq, payload, created_at FROM events WHERE instance_id = ? AND type = ? AND consumed_by IS NULL ORDER BY seq LIMIT 1',
      instanceId,
      type
    )
    if (!row) return null
    this.run('UPDATE events SET consumed_by = ? WHERE seq = ?', stepKey, row.seq)
    return { payload: JSON.parse(row.payload), createdAt: row.created_at }
  }

  // Logs

  addLog(instanceId: string, run: number, level: LogLevel, text: string): void {
    this.run(
      'INSERT INTO logs (instance_id, run, level, text, at) VALUES (?, ?, ?, ?, ?)',
      instanceId,
      run,
      level,
      text,
      this.iso()
    )
    this.run(
      `DELETE FROM logs WHERE instance_id = ? AND seq <= (
         SELECT seq FROM logs WHERE instance_id = ? ORDER BY seq DESC LIMIT 1 OFFSET ?
       )`,
      instanceId,
      instanceId,
      LOG_LINES_KEPT
    )
  }
  logs(instanceId: string, limit: number): LogLine[] {
    return this.all<{ run: number; level: LogLevel; text: string; at: string }>(
      'SELECT run, level, text, at FROM logs WHERE instance_id = ? ORDER BY seq DESC LIMIT ?',
      instanceId,
      limit
    ).reverse()
  }
}

function definitionOf(row: WorkflowRow): WorkflowDefinition {
  return {
    name: row.name,
    description: row.description,
    version: row.version,
    language: row.language as WorkflowLanguage,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function summaryOf(row: InstanceRow): InstanceSummary {
  return {
    id: row.id,
    workflow: row.workflow,
    version: row.version,
    status: row.status,
    owner: row.owner,
    output: fromJson(row.output),
    error: errorOf(row.error),
    wakeAt: isoOf(row.wake_at),
    waitingFor: row.waiting_for ? (JSON.parse(row.waiting_for) as string[]) : [],
    runs: row.runs,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finishedAt: row.finished_at
  }
}

function stepOf(row: StepRow): StepRecord {
  return {
    type: row.type,
    name: row.name,
    count: row.count,
    status: row.status,
    attempts: row.attempts,
    output: fromJson(row.output),
    error: errorOf(row.error),
    wakeAt: isoOf(row.wake_at),
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    eventType: row.event_type,
    inputSchema: row.input_schema ? (JSON.parse(row.input_schema) as JsonSchema) : null
  }
}
