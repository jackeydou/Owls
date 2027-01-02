import {
  type AgentProvider,
  type AppEvent,
  isActiveSession,
  isOpenRequest,
  type Session,
  type SessionEntry,
  type SessionHead,
  sessionHead
} from '../../shared/app.js'
import type { OwltoStore } from './store.js'

/** How long changes gather before they are saved and sent, such as streamed text. */
const FLUSH_MS = 70

/**
 * One runtime's sessions. It keeps every session's head in memory, but a conversation only
 * while its turn runs or has unsaved changes; any other is read from the store when asked
 * for, and let go once nothing uses it.
 *
 * Runtimes change a session in place and then call `changed`, so there must never be two
 * copies of one: `loose` finds a session that something still holds before reading it again.
 */
export class SessionShelf {
  private readonly heads = new Map<string, SessionHead>()
  private readonly held = new Map<string, Session>()
  private readonly loose = new Map<string, WeakRef<Session>>()
  private readonly dirty = new Set<string>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private closed = false

  constructor(
    private readonly store: Pick<
      OwltoStore,
      'sessionHeads' | 'session' | 'saveSession' | 'removeSession'
    >,
    provider: AgentProvider,
    private readonly emit: (event: AppEvent) => void
  ) {
    for (const head of store.sessionHeads(provider)) {
      this.heads.set(head.id, head)
      if (isActiveSession(head) || head.requests.length) this.recover(head.id)
    }
  }

  /** Ends a turn that was under way when Owlto last closed; nothing answers it anymore. */
  private recover(id: string): void {
    const session = this.get(id)
    if (!session) return
    if (isActiveSession(session)) {
      session.status = 'interrupted'
      session.error = { code: 'interrupted', message: '' }
      session.turnId = null
    }
    for (const request of session.requests)
      if (isOpenRequest(request)) request.status = 'unavailable'
    endRunningItems(session)
    this.store.saveSession(session)
    this.heads.set(id, sessionHead(session))
  }

  has(id: string): boolean {
    return this.heads.has(id)
  }
  /** A session as listed, without reading its conversation. */
  entry(id: string): SessionEntry | undefined {
    return this.held.get(id) ?? this.heads.get(id)
  }
  /** Active sessions whole, the others as heads. Saves and sends pending changes first. */
  list(): SessionEntry[] {
    this.flush()
    return [...this.heads].map(([id, head]) => this.held.get(id) ?? head)
  }
  /** The session with its conversation, read from the store when it is not in memory. */
  get(id: string): Session | undefined {
    if (!this.heads.has(id)) return undefined
    const known = this.held.get(id) ?? this.loose.get(id)?.deref()
    if (known) return known
    const session = this.store.session(id)
    if (!session) return undefined
    if (!isActiveSession(session)) endRunningItems(session)
    this.loose.set(id, new WeakRef(session))
    return session
  }
  /** The session an agent knows by its own thread id. */
  byThread(threadId: unknown): Session | undefined {
    for (const [id, head] of this.heads)
      if ((this.held.get(id) ?? head).threadId === threadId) return this.get(id)
    return undefined
  }
  active(): Session[] {
    return [...this.held.values()].filter(isActiveSession)
  }
  /** Takes in a new session, then saves and sends it. */
  add(session: Session): void {
    this.heads.set(session.id, sessionHead(session))
    this.loose.set(session.id, new WeakRef(session))
    this.changed(session, true)
  }
  /** Forgets a session and deletes it from the store. */
  remove(id: string): void {
    this.store.removeSession(id)
    this.heads.delete(id)
    this.held.delete(id)
    this.loose.delete(id)
    this.dirty.delete(id)
    this.emit({ type: 'removed', sessionId: id })
  }
  /** Saves and sends a changed session, at once or with the changes that follow shortly. */
  changed(session: Session, immediate = false): void {
    if (this.closed || !this.heads.has(session.id)) return
    session.updatedAt = new Date().toISOString()
    this.held.set(session.id, session)
    this.dirty.add(session.id)
    if (immediate) this.flush()
    else if (!this.timer) this.timer = setTimeout(() => this.flush(), FLUSH_MS)
  }
  flush(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    for (const id of [...this.dirty]) {
      const session = this.held.get(id)
      if (!session) continue
      this.store.saveSession(session)
      this.dirty.delete(id)
      this.heads.set(id, sessionHead(session))
      if (!isActiveSession(session)) this.held.delete(id)
      this.emit({ type: 'session', session })
    }
  }
  /** Saves what is pending; later changes are dropped. */
  close(): void {
    this.flush()
    this.closed = true
  }
}

/** Nothing runs in a session whose turn ended, whatever its last save said. */
function endRunningItems(session: Session): void {
  for (const item of session.items) if (item.status === 'running') item.status = 'interrupted'
}
