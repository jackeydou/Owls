import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { type InstanceSummary, type WorkflowAgentRunner, WorkflowEngine } from '@owlto/workflows'
import Database from 'better-sqlite3'
import type { SqliteClient } from '../app/store.js'

/** Who started a run: a Router thread, and the worker in it when a worker did. */
export type WorkflowOwner = { threadId: string; workerId: string | null }

/**
 * The engine stores an owner as one string, `<threadId>/<workerId | router>`, so a thread's
 * runs can be listed by prefix.
 */
export const ownerKey = (owner: WorkflowOwner) => `${owner.threadId}/${owner.workerId ?? 'router'}`
export const threadOwnerPrefix = (threadId: string) => `${threadId}/`
export function parseOwner(key: string | null): WorkflowOwner | null {
  if (!key) return null
  const at = key.lastIndexOf('/')
  if (at <= 0) return null
  const worker = key.slice(at + 1)
  return { threadId: key.slice(0, at), workerId: worker === 'router' ? null : worker }
}

export type WorkflowServiceOptions = {
  dataRoot: string
  /** The host's build of `@owlto/workflows/runner`. */
  runnerEntry: string
  openDatabase?: (path: string) => SqliteClient
  /** A run an agent started ended on its own; tell that agent. */
  finished: (owner: WorkflowOwner, run: InstanceSummary) => void
  /** Something a list of workflows or runs shows changed. */
  changed?: () => void
  /** Answers scripts' agent calls on the user's agents. */
  agents?: WorkflowAgentRunner
}

/**
 * Workflows in an Owlto host: the engine with its own database, `workflows/workflows.db`
 * under the data root, apart from `owlto.db`. Compiled scripts go in `workflows/build`.
 */
export class WorkflowService {
  readonly engine: WorkflowEngine
  private readonly database: SqliteClient

  constructor(options: WorkflowServiceOptions) {
    const home = join(options.dataRoot, 'workflows')
    mkdirSync(home, { recursive: true })
    const file = join(home, 'workflows.db')
    this.database = options.openDatabase ? options.openDatabase(file) : new Database(file)
    this.engine = new WorkflowEngine({
      database: this.database,
      runnerEntry: options.runnerEntry,
      buildDir: join(home, 'build'),
      changed: () => options.changed?.(),
      agents: options.agents,
      settled: (run) => {
        const owner = parseOwner(run.owner)
        if (owner) options.finished(owner, run)
      }
    })
  }

  start(): void {
    this.engine.start()
  }

  close(): void {
    this.engine.close()
    this.database.close()
  }
}
