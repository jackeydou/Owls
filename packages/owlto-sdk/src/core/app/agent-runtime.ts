import { realpathSync } from 'node:fs'
import type {
  AgentConnection,
  AgentProvider,
  AgentRequest,
  AppEvent,
  CreateSession,
  Failure,
  Project,
  RespondRequest,
  SendMessage,
  Session,
  TurnInput
} from '../../shared/app.js'
import type { AgentUsage } from '../../shared/usage.js'
import type { TurnUsage } from '../../shared/usage-stats.js'
import type { TurnProfiles } from '../router/service.js'
import { type AttachmentFile, userItemFields } from './attachments.js'
import { OwltoError, toFailure } from './errors.js'
import type { OwltoStore } from './store.js'

export const isActiveSession = (s: Session): boolean =>
  ['starting', 'running', 'waiting'].includes(s.status)

/** Shared session store, debounced persistence, validation, and lifecycle for coding agent runtimes. */
export abstract class BaseAgentService {
  protected readonly sessions = new Map<string, Session>()
  private readonly dirty = new Set<string>()
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  protected profiles: TurnProfiles | null = null
  protected recordUsage: WorkerUsageRecorder = () => {}
  protected closed = false

  constructor(
    protected readonly store: OwltoStore,
    protected readonly emit: (event: AppEvent) => void,
    protected readonly provider: AgentProvider
  ) {
    for (const session of store.sessions()) {
      if (session.provider !== provider) continue
      if (isActiveSession(session)) {
        session.status = 'interrupted'
        session.error = { code: 'interrupted', message: '' }
        session.turnId = null
      }
      for (const request of session.requests) {
        if (request.status === 'pending' || request.status === 'answering')
          request.status = 'unavailable'
      }
      for (const item of session.items) {
        if (item.status === 'running') item.status = 'interrupted'
      }
      this.sessions.set(session.id, session)
      this.store.saveSession(session)
    }
  }

  /** Lets the Router give each worker turn its instructions and report format. */
  setTurnProfiles(profiles: TurnProfiles): void {
    this.profiles = profiles
  }
  setUsageRecorder(recorder: WorkerUsageRecorder): void {
    this.recordUsage = recorder
  }
  owns(sessionId: string): boolean {
    return this.sessions.has(sessionId)
  }
  hasActiveTasks(): boolean {
    return [...this.sessions.values()].some(isActiveSession)
  }
  archive(id: string): void {
    const session = this.getSession(id)
    if (isActiveSession(session)) throw new OwltoError('busy', 'Stop the task before removing it.')
    this.store.removeSession(id)
    this.sessions.delete(id)
    this.emit({ type: 'removed', sessionId: id })
  }

  protected buildSession(
    input: CreateSession,
    place: SessionPlace | undefined,
    effort: Session['effort']
  ): Session {
    const cwd = sessionCwd(input.cwd, place, this.store.projects())
    const now = new Date().toISOString()
    const session: Session = {
      id: crypto.randomUUID(),
      provider: this.provider,
      threadId: null,
      title: '',
      cwd,
      projectPath: sessionProject(cwd, place),
      model: input.model,
      effort,
      permission: input.permission,
      status: 'idle',
      turnId: null,
      error: null,
      items: [],
      requests: [],
      diff: '',
      tokens: null,
      createdAt: now,
      updatedAt: now
    }
    this.sessions.set(session.id, session)
    this.changed(session, true)
    return session
  }

  protected beginUserTurn(session: Session, input: RuntimeSend, turnId: string | null): void {
    session.error = null
    session.diff = ''
    if (!session.title) session.title = input.text.split('\n')[0].slice(0, 90)
    session.items.push({
      id: input.commandId,
      kind: 'user',
      status: 'completed',
      text: input.text,
      detail: '',
      turnId,
      ...userItemFields(input)
    })
  }

  protected getSession(id: string): Session {
    const session = this.sessions.get(id)
    if (!session) throw new OwltoError('task_not_found', 'Task not found.')
    return session
  }

  protected refreshWaiting(session: Session): void {
    if (session.status === 'waiting' && !session.requests.some((r) => r.status === 'pending'))
      session.status = 'running'
  }

  protected assertAnswers(request: AgentRequest, answers: RespondRequest['answers']): void {
    if (
      request.kind === 'question' &&
      request.questions.some((q) => !answers?.[q.id]?.some((answer) => answer.trim()))
    )
      throw new OwltoError('answer_required', 'Answer each question before continuing.')
  }

  protected validateModelSelection(
    models: readonly { id: string; efforts?: readonly string[] }[],
    model: string | null,
    effort: Session['effort'],
    label: string,
    checkEffort = true
  ): void {
    if (checkEffort && !model && effort)
      throw new OwltoError(
        'effort_unavailable',
        'Choose a model before selecting its reasoning effort.'
      )
    if (!model) return
    const entry = models.find((m) => m.id === model)
    if (!entry)
      throw new OwltoError(
        'model_unavailable',
        `This model is not available in the connected ${label} account.`
      )
    if (checkEffort && effort && entry.efforts && !entry.efforts.includes(effort))
      throw new OwltoError(
        'effort_unavailable',
        'This reasoning effort is not supported by the selected model.'
      )
  }

  protected fallbackFailure(error: unknown, fallback: Failure['code']): Failure {
    const failure = toFailure(error)
    return failure.code === 'native_error' && !failure.message
      ? { code: fallback, message: '' }
      : failure
  }

  protected changed(session: Session, immediate = false): void {
    if (this.closed) return
    session.updatedAt = new Date().toISOString()
    this.dirty.add(session.id)
    if (immediate) this.flush()
    else if (!this.flushTimer) this.flushTimer = setTimeout(() => this.flush(), 70)
  }

  protected flush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.flushTimer = null
    for (const id of this.dirty) {
      const session = this.sessions.get(id)
      if (!session) continue
      this.store.saveSession(session)
      this.emit({ type: 'session', session })
    }
    this.dirty.clear()
  }
}

/** Shared helpers for runtimes that start a fresh CLI process per turn (Claude Code, ACP). */
export abstract class PerTurnAgentService extends BaseAgentService {
  protected readonly preparing = new Map<string, { stopped: boolean }>()
  protected notesFolder: () => string | null = () => null

  /** The user's notes folder, which sessions may read without asking; null while Notes are off. */
  setNotesFolder(folder: () => string | null): void {
    this.notesFolder = folder
  }
  sessionList(): Session[] {
    this.flush()
    return [...this.sessions.values()]
  }
  /**
   * Creates a Router worker's worktree before the agent starts in it. False when
   * it was stopped meanwhile and the turn must not start.
   */
  protected async prepared(session: Session, previous: Session['status']): Promise<boolean> {
    const preparing = { stopped: false }
    this.preparing.set(session.id, preparing)
    try {
      await this.profiles?.prepare(session.id)
    } catch (error) {
      session.status = previous
      this.changed(session, true)
      throw error
    } finally {
      this.preparing.delete(session.id)
    }
    if (!preparing.stopped) return true
    session.status = 'interrupted'
    this.changed(session, true)
    this.profiles?.settled(session.id, { status: 'interrupted', structured: null, text: '' })
    return false
  }
}

/**
 * Where a worker session runs when its `cwd` is not a project's own folder: a
 * worker's worktree of a registered project, which may not exist yet, or the
 * workspace folder the host made for tasks that belong to no project.
 */
export type SessionPlace = { kind: 'worktree'; projectPath: string } | { kind: 'workspace' }

/**
 * The working directory a new session gets, after checking that it may run
 * there: a registered project, a worktree of one, or the workspace folder.
 */
export function sessionCwd(
  cwd: string,
  place: SessionPlace | undefined,
  projects: Project[]
): string {
  if (place?.kind === 'workspace') return realpathSync(cwd)
  const resolved = place ? cwd : realpathSync(cwd)
  const projectPath = place?.projectPath ?? resolved
  if (!projects.some((p) => p.path === projectPath))
    throw new OwltoError('project_required', 'Choose a project before starting a task.')
  return resolved
}

/** The registered project a session at `cwd` (from `sessionCwd`) works for. */
export function sessionProject(cwd: string, place: SessionPlace | undefined): string | null {
  if (place?.kind === 'workspace') return null
  return place?.projectPath ?? cwd
}

/**
 * A turn as a runtime receives it: attachments carry the path of main's copy.
 * `author` marks a message the user wrote to a worker, so its item says so.
 */
export type RuntimeTurn = Omit<TurnInput, 'attachments'> & { attachments?: AttachmentFile[] }
export type RuntimeSend = Omit<SendMessage, keyof TurnInput> & RuntimeTurn

/** Receives the token usage a worker session's turn reported, one call per model. */
export type WorkerUsageRecorder = (sessionId: string, usage: TurnUsage) => void

/**
 * What the host needs from each worker provider's runtime. A session belongs to
 * the runtime that created it for its whole life.
 */
export interface AgentRuntime {
  owns(sessionId: string): boolean
  connectionState(): AgentConnection
  /** Ends the connection until the user connects again; throws `busy` while work runs. */
  disconnect(): AgentConnection
  hasActiveTasks(): boolean
  setTurnProfiles(profiles: TurnProfiles): void
  /** Where the runtime reports each turn's token usage. */
  setUsageRecorder(recorder: WorkerUsageRecorder): void
  /** The account's plan usage, in the agent's own terms, or why it cannot report any. */
  usage(): AgentUsage | Promise<AgentUsage>
  /** `place` marks a session outside a project's own folder; see `SessionPlace`. */
  createSession(input: CreateSession, place?: SessionPlace): Session
  /** A runtime that cannot take an attachment inline lists its path in the text instead. */
  send(input: RuntimeSend): Promise<void>
  /** Resolves `not_running` when no turn can take the message; the caller queues it. */
  steer(
    sessionId: string,
    input: RuntimeTurn
  ): 'steered' | 'not_running' | Promise<'steered' | 'not_running'>
  interrupt(sessionId: string): Promise<void>
  respond(input: RespondRequest): void
  archive(sessionId: string): void
  close(): void
}
