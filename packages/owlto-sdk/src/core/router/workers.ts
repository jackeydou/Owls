import { createHash } from 'node:crypto'
import { basename, isAbsolute, relative, sep } from 'node:path'
import { projectTiers } from '../../shared/agents.js'
import type {
  AgentModel,
  AgentProvider,
  AppEvent,
  AppSettings,
  CreateSession,
  Project,
  RespondRequest,
  SendMessage,
  Session,
  TurnInput
} from '../../shared/app.js'
import type { AssistantIdentity } from '../../shared/assistant.js'
import type { Attachment } from '../../shared/attachments.js'
import { defaultProjectSettings, type ProjectSettings } from '../../shared/projects.js'
import {
  DEFAULT_WORKTREE_CLEANUP_DAYS,
  type PendingWorkerMessage,
  PREVIEW_HISTORY_LIMIT,
  type PreviewArtifact,
  type RouterWorker,
  STEER_MODES,
  type WorkerArtifact,
  type WorkerPullRequestLink,
  type WorkerReport,
  type WorkerStatus
} from '../../shared/router.js'
import { isResolvable } from '../../shared/worker-state.js'
import type { SessionPlace } from '../app/agent-runtime.js'
import type { AttachmentFile } from '../app/attachments.js'
import { OwltoError } from '../app/errors.js'
import { safeText } from '../app/values.js'
import { type AgentToolkit, EMPTY_TOOLKIT } from '../toolkit/service.js'
import { chooseAgent } from './agent-choice.js'
import type { InboxEvent, InboxEventBody } from './events.js'
import {
  appsInstructions,
  notesInstructions,
  previewInstructions,
  projectInstructions,
  WORKER_INSTRUCTIONS,
  WORKSPACE_INSTRUCTIONS,
  worktreeInstructions
} from './prompt.js'
import {
  parseReport,
  parseToolReport,
  type ReportToolResult,
  WORKER_REPORT_JSON_SCHEMA
} from './report.js'
import type { RouterStore } from './store.js'
import type { TaskArtifacts } from './task-artifacts.js'
import {
  type DispatchTaskInput,
  type DispatchTaskResult,
  type MessageWorkerInput,
  type MessageWorkerResult,
  RouterToolError,
  type StopWorkerResult,
  WORKSPACE_PROJECT
} from './tools.js'
import type {
  ApproveWorkerInput,
  ApproveWorkerResult,
  WorkerDispatch,
  WorkerMessageMode
} from './worker-target.js'
import type { WorkerTool } from './worker-tools.js'
import type { WorkerWorkspaces, WorktreeRepo, WorktreeWorkspace } from './worktrees.js'

/**
 * The report tool a task service attaches to a worker's turn. Every agent gets
 * the same tool: Claude Code as an in-process MCP server, Codex as a dynamic
 * tool, and Cursor through `endpoint`, a local Streamable HTTP MCP server.
 */
export type ReportTool = {
  /** Records a report the worker sent; returns the text its agent sees. */
  call(input: unknown): ReportToolResult
  /** The MCP endpoint serving this worker's report tool. */
  endpoint(): Promise<string>
}
/** What a task service asks before each turn, and reports after it. */
export type TurnProfile = {
  instructions: string
  /** The final-message format, for a turn that cannot attach the report tool. */
  reportSchema: Record<string, unknown>
  report: ReportTool
  /** Owlto's other worker tools, such as automations; served next to `report`. */
  tools: WorkerTool[]
  /** Folders outside the session's `cwd` its agent may write without asking, such as its task artifacts folder. */
  writable: string[]
  /** The Skills & MCP the user turned on for this worker's coding agent; never rejects. */
  toolkit(): Promise<AgentToolkit>
}
export type TurnOutcome = {
  status: 'completed' | 'failed' | 'interrupted'
  /** Claude Code `structured_output`; null when the agent ran without an output schema. */
  structured: unknown
  text: string
  /** The session's last item when the turn ended; the worker panel folds through it once reported. */
  lastItemId?: string | null
}
export interface TurnProfiles {
  /**
   * Runs before every turn of a session, so a worker's worktree exists before
   * the agent starts. Returns the directories outside the session's `cwd`
   * that its agent must be able to write, such as the git metadata that a
   * worker's commits go to.
   */
  prepare(sessionId: string): Promise<string[]>
  /** Null once the session no longer belongs to a worker. */
  profile(sessionId: string): TurnProfile | null
  settled(sessionId: string, outcome: TurnOutcome): void
}

/** The parts of the task host a Router needs to start and observe workers. */
/** A follow-up for a worker: the Router's, or the user's own with any files. */
export type WorkerMessage = MessageWorkerInput & { attachments?: Attachment[]; author?: 'user' }

/** What the pool needs from mini apps: the skill to name, and whether an app may be reported. */
export type WorkerAppsCheck = {
  skillFile: string
  reportProblem(appId: string): string | null
}

/** The previews among a report's artifacts. */
const previewsIn = (artifacts: readonly WorkerArtifact[]) =>
  artifacts.filter((a): a is PreviewArtifact => a.kind === 'preview')

/**
 * A worker's previews: its own list, or for a worker saved before it kept one, the
 * previews of its last report. Every reader and writer starts from this.
 */
const previewsOf = (worker: RouterWorker): PreviewArtifact[] =>
  worker.previews ?? previewsIn(worker.report?.artifacts ?? [])

/**
 * Previews merged one per file: a later entry for the same file replaces the earlier one
 * and moves to the end, whether it came in the same report or a later one. The newest
 * `PREVIEW_HISTORY_LIMIT` are kept.
 */
export function mergePreviews(
  kept: readonly PreviewArtifact[],
  added: readonly PreviewArtifact[]
): PreviewArtifact[] {
  const byRef = new Map<string, PreviewArtifact>()
  for (const preview of [...kept, ...added]) {
    byRef.delete(preview.ref)
    byRef.set(preview.ref, preview)
  }
  return [...byRef.values()].slice(-PREVIEW_HISTORY_LIMIT)
}

/** A progress note with artifacts, such as previews, is kept for the Router, never superseded. */
const disposableProgress = (e: InboxEvent, workerId: string) =>
  e.kind === 'worker_progress' && e.workerId === workerId && !e.artifacts.length

/** Adds a message to what a worker sends when its next turn starts. */
function queueTurn(worker: RouterWorker, turn: TurnInput): void {
  const fromUser = turn.author === 'user'
  // Mixed with the Router's words, the queued message reads as the Router's.
  worker.nextFromUser = worker.next === null ? fromUser : Boolean(worker.nextFromUser) && fromUser
  if (turn.text) worker.next = worker.next ? `${worker.next}\n\n${turn.text}` : turn.text
  else worker.next ??= ''
  if (turn.attachments?.length)
    worker.nextAttachments = [...(worker.nextAttachments ?? []), ...turn.attachments]
}

function clearQueue(worker: RouterWorker): void {
  worker.next = null
  delete worker.nextAttachments
  delete worker.nextFromUser
}

/** Moves the user's pending messages, oldest first, into what the next turn sends. */
function flushPending(worker: RouterWorker): void {
  for (const message of worker.pending ?? [])
    queueTurn(worker, {
      text: message.text,
      author: 'user',
      ...(message.attachments?.length ? { attachments: message.attachments } : {})
    })
  delete worker.pending
}

const pendingTurn = (message: PendingWorkerMessage): TurnInput => ({
  text: message.text,
  author: 'user',
  ...(message.attachments?.length ? { attachments: message.attachments } : {})
})

export type WorkerHost = {
  projects(): Project[]
  /** The engine's working directory for a thread with no default project. */
  threadHome(): string
  /** Where workers run tasks that belong to no project; created when missing. */
  workspace(): string
  settings(): AppSettings
  /** This device's assistant, whose name the Router answers by; null when it is not known. */
  assistant?(): AssistantIdentity | null
  providerReady(provider: AgentProvider): boolean
  /** The models the agent offers now; empty while it is not connected. */
  agentModels(provider: AgentProvider): AgentModel[]
  /** `place` marks a session in a project's worktree or in the workspace folder. */
  createSession(input: CreateSession, place?: SessionPlace): Session
  /** Removes a stopped worker's session; the `removed` event does the rest. */
  remove(sessionId: string): void
  send(input: SendMessage): Promise<void>
  steer(sessionId: string, input: TurnInput): Promise<'steered' | 'not_running'>
  interrupt(sessionId: string): Promise<void>
  /** Answers a pending request; throws `request_unavailable` once it is no longer pending. */
  respond(input: RespondRequest): void
  /** Main's copies of staged attachments; refuses when one of them is gone. */
  attachmentFiles(list: Attachment[]): Promise<AttachmentFile[]>
}

/** How workers reach the Router Inbox. */
export type WorkerInbox = {
  /** Adds an event; `wake` false leaves it for the next batch instead of starting one. */
  add(routerId: string, body: InboxEventBody, wake?: boolean): void
  /** Settles a worker's events that are still pending. */
  settle(
    routerId: string,
    match: (event: InboxEvent) => boolean,
    status: 'superseded' | 'dropped'
  ): void
}

/** How many of a thread's events about a worker are searched for its forward. */
const FORWARD_LOOKBACK = 50
/** Longest title kept for the UI; models sometimes write a sentence. */
const TITLE_LIMIT = 60
/** Global cap on workers that are starting, running, or waiting for approval. */
export const WORKER_LIMIT = 4
/** Dispatches beyond this many queued workers are refused. */
export const QUEUE_LIMIT = 16
/** Minimum gap between Codex worker starts, which lowers one-off 429s (F5). */
export const CODEX_START_GAP_MS = 1000
/** How often finished workers' worktrees are checked against the cleanup setting. */
const WORKTREE_SWEEP_MS = 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
/** An archived thread's worker that ran this recently keeps its worktree until the next sweep. */
const ARCHIVE_GRACE_MS = 10 * 60 * 1000
/** Workers whose turn is over; only their worktrees may be parked. */
const FINISHED_STATUSES: ReadonlySet<WorkerStatus> = new Set([
  'reported',
  'idle',
  'stopped',
  'failed'
])
export const activeWorker = (w: RouterWorker) =>
  w.status === 'starting' || w.status === 'running' || w.status === 'waiting'
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const worktreeOf = (w: RouterWorker): WorktreeWorkspace | null =>
  w.workspace.kind === 'worktree' ? w.workspace : null

/**
 * Router workers: ordinary tasks started through the host, plus the queue
 * that holds dispatches beyond the concurrency limit. Workers that can write
 * get their own git worktree where the project allows it; two writers never
 * run in the same checkout at once (RFC 11, 11.1).
 */
export class WorkerPool implements TurnProfiles {
  private readonly workers = new Map<string, RouterWorker>()
  /** Workers the Router asked to stop, whose stop needs no new batch. */
  private readonly stopping = new Set<string>()
  /** Workers whose turn is cancelled so a steered message can start the next one. */
  private readonly restarting = new Set<string>()
  /** Final reports sent through the report tool during the current turn, by worker. */
  private readonly turnReports = new Map<string, WorkerReport>()
  /** Worktrees being parked, by worker; a turn waits for its worker's before it starts. */
  private readonly parking = new Map<string, Promise<boolean>>()
  /** When each worker last began preparing a turn in this run, so parking leaves it alone. */
  private readonly touched = new Map<string, number>()
  private sweepTimer: ReturnType<typeof setInterval> | null = null
  private nextCodexStart = 0
  private closed = false
  /** Where workers keep previews for the user; previews are not offered without it. */
  private artifacts: TaskArtifacts | null = null
  private miniapps: WorkerAppsCheck | null = null
  private toolkitFor: ((provider: AgentProvider) => Promise<AgentToolkit>) | null = null
  /** Settles once startup cleanup of worktrees has run. */
  readonly recovered: Promise<void>

  constructor(
    private readonly store: RouterStore,
    private readonly host: WorkerHost,
    private readonly inbox: WorkerInbox,
    private readonly emit: (worker: RouterWorker) => void,
    private readonly workspaces: WorkerWorkspaces,
    private readonly reportEndpoint: (sessionId: string) => Promise<string>,
    /** The tools besides `report` a worker gets in its turns. */
    private readonly extraTools: (worker: RouterWorker) => WorkerTool[] = () => [],
    /** The user's notes folder, named in worker instructions; null leaves it out. */
    private readonly notesFolder: () => string | null = () => null,
    private readonly codexStartGapMs = CODEX_START_GAP_MS
  ) {
    for (const worker of store.workers()) {
      this.workers.set(worker.id, worker)
      // The task services interrupt their turns on restart; tell the Router on its next batch.
      if (activeWorker(worker)) {
        const event = this.endRun(worker, 'stopped')
        this.save(worker)
        this.inbox.add(worker.routerId, event, false)
      }
    }
    this.recovered = this.recover()
    void this.recovered.then(() => this.sweepWorktrees())
    this.sweepTimer = setInterval(() => void this.sweepWorktrees(), WORKTREE_SWEEP_MS)
    // The sweep never keeps a process alive on its own.
    this.sweepTimer.unref?.()
  }

  attachArtifacts(artifacts: TaskArtifacts): void {
    this.artifacts = artifacts
  }

  /** Gives workers the Skills & MCP the user added for their coding agent. */
  attachToolkit(toolkit: (provider: AgentProvider) => Promise<AgentToolkit>): void {
    this.toolkitFor = toolkit
  }

  /**
   * Names the mini app skill in Apps workers' instructions, and checks app artifacts: a
   * report may only point at an app that exists and last built cleanly.
   */
  attachMiniapps(miniapps: WorkerAppsCheck): void {
    this.miniapps = miniapps
  }

  /**
   * The preview a worker reported for a file, by the file's real path; null when no
   * worker reported one, or the file is no longer a valid preview.
   */
  taskPreview(realPath: string): {
    workerId: string
    title: string
    format: PreviewArtifact['format']
    tooLarge: boolean
  } | null {
    const artifacts = this.artifacts
    if (!artifacts) return null
    for (const worker of this.snapshot()) {
      for (const artifact of previewsOf(worker)) {
        if (artifact.ref !== realPath) continue
        const checked = artifacts.check(worker.id, artifact.ref, artifact.format)
        const found = { workerId: worker.id, title: artifact.title, format: artifact.format }
        // A file that grew past its limit is still this preview; the viewer says why it cannot render it.
        if (!checked.ok && checked.reason === 'too_large') return { ...found, tooLarge: true }
        if (checked.ok && checked.path === realPath) return { ...found, tooLarge: false }
      }
    }
    return this.unreportedPage(artifacts, realPath)
  }

  /**
   * An HTML page a worker wrote in its own artifacts folder but did not report as a
   * preview (reported as a plain file, or only linked): it renders like a reported one,
   * titled by its file name. Files anywhere else still show as source.
   */
  private unreportedPage(
    artifacts: TaskArtifacts,
    realPath: string
  ): { workerId: string; title: string; format: 'html'; tooLarge: boolean } | null {
    const root = artifacts.trustedRoot()
    if (!root) return null
    const inside = relative(root, realPath)
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) return null
    const workerId = inside.split(sep)[0]
    if (!workerId || !this.workers.has(workerId)) return null
    const checked = artifacts.check(workerId, realPath, 'html')
    const found = { workerId, title: basename(realPath), format: 'html' as const }
    if (!checked.ok && checked.reason === 'too_large') return { ...found, tooLarge: true }
    if (checked.ok && checked.path === realPath) return { ...found, tooLarge: false }
    return null
  }

  snapshot(): RouterWorker[] {
    return [...this.workers.values()].sort(
      (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)
    )
  }
  list(routerId: string): RouterWorker[] {
    return [...this.workers.values()].filter((w) => w.routerId === routerId)
  }
  get(id: string): RouterWorker | undefined {
    return this.workers.get(id)
  }
  /** Keeps `updatedAt`, because finding a pull request is not activity on the worker. */
  linkPullRequest(id: string, link: WorkerPullRequestLink): void {
    const worker = this.workers.get(id)
    if (!worker || this.closed) return
    worker.pullRequest = link
    this.store.saveWorker(worker)
    this.emit(worker)
  }

  /**
   * Creates a worker task and starts it, or queues it when the limit or the
   * checkout's writer is busy. A retried call reuses its worker: by goal hash
   * within a batch (`seen`), or by the id the sender chose.
   */
  async dispatch(request: WorkerDispatch): Promise<DispatchTaskResult> {
    const { input, seen } = request
    const settings = this.host.settings()
    const project = this.projectFor(request.defaultProjectId, input)
    const { provider, permission, ...selection } = chooseAgent(
      {
        provider: input.provider,
        tier: input.tier,
        permission: request.permission,
        picked: request.picked,
        selection: request.selection
      },
      {
        // Tasks in no project follow the app's model tiers.
        tiers: projectTiers(project?.settings?.agents ?? null, settings.agentTiers),
        agents: settings.agents,
        ready: (p) => this.host.providerReady(p),
        models: (p) => this.host.agentModels(p)
      }
    )
    const key = createHash('sha256')
      .update(project?.id ?? '')
      .update('\0')
      .update(input.goal)
      .update('\0')
      .update(input.context ?? '')
      .digest('hex')
    const repeated = () => {
      const worker = this.workers.get(request.workerId ?? seen?.get(key) ?? '')
      return worker
        ? {
            workerId: worker.id,
            status: worker.status === 'queued' ? ('queued' as const) : ('started' as const),
            ...this.place(worker)
          }
        : null
    }
    const before = repeated()
    if (before) return before
    const parent = input.parent ? this.parentFor(request.routerId, input.parent) : null
    if ([...this.workers.values()].filter((w) => w.status === 'queued').length >= QUEUE_LIMIT)
      throw new RouterToolError(
        'worker_limit_reached',
        `At most ${QUEUE_LIMIT} workers can wait to start. Wait for some to report.`
      )
    // The workspace folder is shared scratch space, not a repository, so it gets no worktrees.
    const wantsWorktree =
      project !== null &&
      permission !== 'read-only' &&
      settings.router.worktrees &&
      input.workspace !== 'checkout'
    const repo = wantsWorktree ? await this.workspaces.inspect(project.path) : null
    // The same call may have finished while the repository was inspected.
    const after = repeated()
    if (after) return after
    const id = request.workerId ?? `w_${crypto.randomUUID().slice(0, 8)}`
    const base = input.base ?? 'head'
    const baseBranch = base === 'parent' ? this.parentBranch(parent, repo) : null
    const workspace = repo
      ? { ...this.workspaces.plan(repo, id, base), baseBranch }
      : ({ kind: 'checkout' } as const)
    let session: Session
    try {
      session =
        workspace.kind === 'worktree' && project
          ? this.host.createSession(
              { provider, cwd: workspace.cwd, permission, ...selection },
              { kind: 'worktree', projectPath: project.path }
            )
          : project
            ? this.host.createSession({ provider, cwd: project.path, permission, ...selection })
            : this.host.createSession(
                { provider, cwd: this.host.workspace(), permission, ...selection },
                { kind: 'workspace' }
              )
    } catch (error) {
      throw new RouterToolError('dispatch_failed', safeText(String(error)).slice(0, 200))
    }
    const now = new Date().toISOString()
    const worker: RouterWorker = {
      id,
      routerId: request.routerId,
      projectId: project?.id ?? null,
      sessionId: session.id,
      provider,
      goal: input.goal,
      title: input.title?.slice(0, TITLE_LIMIT) ?? null,
      parentId: input.parent ?? null,
      context: input.context ?? null,
      pullRequest: null,
      permission,
      next: input.context ? `${input.goal}\n\nContext:\n${input.context}` : input.goal,
      status: 'queued',
      workspace,
      report: null,
      degraded: false,
      createdAt: now,
      updatedAt: now
    }
    // Registered before the first turn so the task service sees the worker profile.
    this.workers.set(worker.id, worker)
    this.save(worker)
    seen?.set(key, worker.id)
    if (!this.canStart(worker))
      return { workerId: worker.id, status: 'queued', ...this.place(worker) }
    if (!(await this.start(worker, false)))
      throw new RouterToolError('dispatch_failed', 'The worker could not start its first turn.')
    return { workerId: worker.id, status: 'started', ...this.place(worker) }
  }

  /**
   * Delivers a Router follow-up: into the running turn when possible, otherwise
   * as the worker's next turn, which may wait in the queue.
   */
  async message(
    routerId: string,
    input: WorkerMessage,
    mode: WorkerMessageMode = 'steer'
  ): Promise<MessageWorkerResult> {
    const worker = this.owned(routerId, input.workerId)
    const turn: TurnInput = {
      text: input.text,
      ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      ...(input.author ? { author: input.author } : {})
    }
    if (activeWorker(worker)) {
      // The user's message waits where they can see it until the turn ends or they steer it in.
      if (mode === 'queue') {
        worker.pending = [
          ...(worker.pending ?? []),
          {
            id: crypto.randomUUID(),
            text: turn.text,
            ...(turn.attachments?.length ? { attachments: turn.attachments } : {}),
            createdAt: new Date().toISOString()
          }
        ]
        this.save(worker)
        return { delivered: 'queued' }
      }
      if (mode === 'steer' && (await this.host.steer(worker.sessionId, turn)) === 'steered')
        return { delivered: 'steered' }
      // The turn is ending; the message becomes the next turn once it settles.
      if (activeWorker(worker)) {
        queueTurn(worker, turn)
        this.save(worker)
        return { delivered: 'queued' }
      }
    }
    queueTurn(worker, turn)
    if (worker.status !== 'queued') worker.status = 'queued'
    this.save(worker)
    if (!this.canStart(worker)) return { delivered: 'queued' }
    if (!(await this.start(worker, false)))
      throw new RouterToolError('dispatch_failed', 'The worker could not start a new turn.')
    return { delivered: 'started' }
  }

  /**
   * Sends one of the user's pending messages now. A running Claude Code or Codex
   * turn takes it in place; a Cursor turn is cancelled and the message starts the
   * next one, with the other pending messages after it. With no turn running, it
   * starts a new turn.
   */
  async steerPending(
    routerId: string,
    workerId: string,
    messageId: string
  ): Promise<'steered' | 'restarting' | 'started' | 'queued'> {
    const worker = this.owned(routerId, workerId)
    const message = worker.pending?.find((m) => m.id === messageId)
    if (!message) return 'queued'
    const take = () => {
      worker.pending = worker.pending?.filter((m) => m.id !== messageId)
      if (!worker.pending?.length) delete worker.pending
    }
    if (activeWorker(worker)) {
      if (STEER_MODES[worker.provider] === 'restart') {
        take()
        queueTurn(worker, pendingTurn(message))
        this.save(worker)
        this.restarting.add(worker.id)
        await this.host.interrupt(worker.sessionId).catch(() => {})
        return 'restarting'
      }
      if ((await this.host.steer(worker.sessionId, pendingTurn(message))) === 'steered') {
        take()
        this.save(worker)
        return 'steered'
      }
      // The turn is ending; the message goes out with the next turn.
      if (activeWorker(worker)) return 'queued'
    }
    if (!worker.pending?.some((m) => m.id === messageId)) return 'queued'
    take()
    const { delivered } = await this.message(routerId, {
      workerId,
      ...pendingTurn(message)
    })
    return delivered
  }

  /** Drops one of the user's pending messages before it is sent. */
  dropPending(routerId: string, workerId: string, messageId: string): void {
    const worker = this.owned(routerId, workerId)
    if (!worker.pending?.some((m) => m.id === messageId)) return
    worker.pending = worker.pending.filter((m) => m.id !== messageId)
    if (!worker.pending.length) delete worker.pending
    this.save(worker)
  }

  /**
   * Stops a worker for the Router or the user. A worker cancelled from the queue
   * never settles a turn, so when the user cancels it the Router hears about it
   * here, with its next batch.
   */
  async stop(
    routerId: string,
    workerId: string,
    by: 'router' | 'user' = 'router'
  ): Promise<StopWorkerResult> {
    const worker = this.owned(routerId, workerId)
    // The user's own stop drops what they lined up; after the Router's they can still send it.
    if (by === 'user') delete worker.pending
    if (worker.status === 'queued') {
      // Canceling an unstarted follow-up keeps the previous report's time.
      const event = worker.report
        ? this.event('worker_stopped', worker)
        : this.endRun(worker, 'stopped')
      if (worker.report) worker.status = 'idle'
      clearQueue(worker)
      this.save(worker)
      if (by === 'user') this.inbox.add(routerId, event, false)
      return { status: 'cancelled' }
    }
    clearQueue(worker)
    if (!activeWorker(worker)) return { status: 'already_idle' }
    this.stopping.add(worker.id)
    await this.host.interrupt(worker.sessionId).catch(() => {})
    return { status: 'stopping' }
  }

  /** The user marks a failed or blocked worker as handled; it runs again only when sent a message. */
  resolve(routerId: string, workerId: string): void {
    const worker = this.owned(routerId, workerId)
    if (!isResolvable(worker) || worker.resolved) return
    worker.resolved = true
    this.save(worker)
  }

  /**
   * Answers a worker's pending approval request. Whichever answer arrives first
   * wins; a later one finds the request resolved.
   */
  async approve(routerId: string, input: ApproveWorkerInput): Promise<ApproveWorkerResult> {
    const worker = this.owned(routerId, input.workerId)
    if (worker.status !== 'waiting') return { status: 'already_resolved' }
    try {
      this.host.respond({
        sessionId: worker.sessionId,
        requestId: input.requestId,
        decision: input.decision === 'approve' ? 'accept' : 'decline'
      })
    } catch (error) {
      if (error instanceof OwltoError && error.code === 'request_unavailable')
        return { status: 'already_resolved' }
      throw error
    }
    return { status: 'answered' }
  }

  /** The list_workers result: newest first, report summaries shortened. */
  describe(routerId: string, status?: WorkerStatus) {
    return this.list(routerId)
      .filter((w) => (status ? w.status === status : w.status !== 'removed'))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
      .map((w) => ({
        workerId: w.id,
        goal: w.goal,
        status: w.status,
        provider: w.provider,
        project: this.projectName(w),
        parent: w.parentId,
        ...this.place(w),
        report: w.report
          ? { status: w.report.status, summary: w.report.summary.slice(0, 300) }
          : null
      }))
  }

  /**
   * The name of the project a worker runs in, while that project exists, or
   * the workspace value for a worker outside any project.
   */
  projectName(worker: RouterWorker): string | null {
    if (worker.projectId === null) return WORKSPACE_PROJECT
    return this.host.projects().find((p) => p.id === worker.projectId)?.name ?? null
  }

  /**
   * The settings of the project a worker runs in, read afresh each time so a
   * change applies from the worker's next turn. Defaults once the project is gone.
   */
  /** Whether the worker runs in the Apps project, where mini apps live. */
  private isAppsWorker(worker: RouterWorker): boolean {
    return this.host.projects().some((p) => p.id === worker.projectId && p.fixed === 'apps')
  }

  projectSettings(worker: RouterWorker): ProjectSettings {
    const project = this.host.projects().find((p) => p.id === worker.projectId)
    return project?.settings ?? defaultProjectSettings
  }

  /** Where a worker runs, as the Router tools describe it. */
  place(worker: RouterWorker): { workspace: 'worktree' | 'checkout'; branch: string | null } {
    const tree = worktreeOf(worker)
    return tree
      ? { workspace: 'worktree', branch: tree.branch }
      : { workspace: 'checkout', branch: null }
  }

  /**
   * Creates or re-attaches a worker's worktree before its turn, whether the
   * Router or the user started it. Task sessions that are not workers pass.
   */
  async prepare(sessionId: string): Promise<string[]> {
    const worker = this.bySession(sessionId)
    if (!worker || worker.status === 'removed') return []
    this.touched.set(worker.id, Date.now())
    const artifacts = this.artifactsFolder(worker)
    const tree = worktreeOf(worker)
    if (!tree) return artifacts
    // A worktree parked meanwhile is checked out again from its branch below.
    await this.parking.get(worker.id)
    try {
      const baseCommit = await this.workspaces.ensure(tree, this.projectSettings(worker).git)
      if (tree.baseCommit !== baseCommit) {
        tree.baseCommit = baseCommit
        this.save(worker)
      }
    } catch {
      throw new OwltoError('worktree_failed', "Owlto could not prepare this worker's git worktree.")
    }
    return [...(await this.workspaces.commitPaths(tree)), ...artifacts]
  }

  /** The worker's task artifacts folder, created when missing; empty without one. */
  private artifactsFolder(worker: RouterWorker): string[] {
    try {
      const folder = this.artifacts?.ensure(worker.id)
      return folder ? [folder] : []
    } catch {
      // A turn without a previews folder still runs; the report tool refuses its previews.
      return []
    }
  }

  /** Removes a worktree the user chose to discard after removing its worker. */
  async discard(routerId: string, workerId: string): Promise<void> {
    const worker = this.workers.get(workerId)
    const tree = worker?.routerId === routerId ? worktreeOf(worker) : null
    if (!worker || !tree || tree.state !== 'kept')
      throw new OwltoError('request_unavailable', 'This worktree is no longer kept.')
    try {
      await this.workspaces.release(tree, true, this.projectSettings(worker).git)
    } catch {
      throw new OwltoError('worktree_failed', 'Owlto could not remove this git worktree.')
    }
    tree.state = 'released'
    this.save(worker)
  }

  /** Starts queued workers that the limits allow, oldest first. */
  schedule(): void {
    if (this.closed) return
    const queued = [...this.workers.values()]
      .filter((w) => w.status === 'queued')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    for (const worker of queued) {
      if (this.canStart(worker)) void this.start(worker, true)
    }
  }

  /** Worker reports in a batch now reach the Router, so their workers are idle again. */
  delivered(events: InboxEvent[]): void {
    for (const event of events) {
      const worker = event.kind === 'worker_report' ? this.workers.get(event.workerId) : null
      if (worker?.status === 'reported') {
        worker.status = 'idle'
        this.save(worker)
      }
    }
  }

  profile(sessionId: string): TurnProfile | null {
    const worker = this.bySession(sessionId)
    if (!worker || worker.status === 'removed') return null
    const tree = worktreeOf(worker)
    const settings = this.projectSettings(worker)
    const project = projectInstructions(settings.instructions)
    const notes = this.notesFolder()
    // Only a folder that really is the worker's own directory is named or made writable.
    const artifacts = this.artifacts?.trustedFolder(worker.id) ?? null
    return {
      instructions: [
        WORKER_INSTRUCTIONS,
        tree ? worktreeInstructions(tree.branch, settings.git.remote) : null,
        worker.projectId === null ? WORKSPACE_INSTRUCTIONS : null,
        this.isAppsWorker(worker) ? appsInstructions(this.miniapps?.skillFile ?? null) : null,
        notes ? notesInstructions(notes) : null,
        artifacts ? previewInstructions(artifacts) : null,
        project
      ]
        .filter(Boolean)
        .join('\n\n'),
      reportSchema: WORKER_REPORT_JSON_SCHEMA,
      report: {
        call: (input) => this.toolReport(sessionId, input),
        endpoint: () => this.reportEndpoint(sessionId)
      },
      tools: this.extraTools(worker),
      writable: artifacts ? [artifacts] : [],
      toolkit: () =>
        this.toolkitFor
          ? this.toolkitFor(worker.provider).catch(() => EMPTY_TOOLKIT)
          : Promise.resolve(EMPTY_TOOLKIT)
    }
  }

  /**
   * A report the worker sent through its report tool. Progress goes to the
   * Router's next batch without starting one; a final report waits for the
   * turn to end, so the Router never hears "done" from a worker still running.
   */
  toolReport(sessionId: string, input: unknown): ReportToolResult {
    const worker = this.bySession(sessionId)
    if (!worker || worker.status === 'removed' || this.closed)
      return { ok: false, text: 'This task is no longer an Owlto worker.' }
    if (!activeWorker(worker))
      return { ok: false, text: 'Owlto takes reports only while your turn is running.' }
    const parsed = parseToolReport(input)
    if (!parsed.ok) return parsed
    const checked = this.checkToolPreviews(worker, parsed.report)
    if (!checked.ok) return checked
    const { report } = checked
    if (report.status === 'progress') {
      this.inbox.settle(worker.routerId, (e) => disposableProgress(e, worker.id), 'superseded')
      if (this.rememberPreviews(worker, report.artifacts)) this.save(worker)
      this.inbox.add(
        worker.routerId,
        {
          ...this.event('worker_progress', worker),
          summary: report.summary,
          artifacts: report.artifacts
        },
        false
      )
      return {
        ok: true,
        text: 'Progress noted for the Router. Keep working, and call report again when you finish.'
      }
    }
    this.turnReports.set(worker.id, report)
    return {
      ok: true,
      text: 'Report received. The Router reads it when your turn ends: finish with a short message for the user and end your turn.'
    }
  }

  settled(sessionId: string, outcome: TurnOutcome): void {
    const worker = this.bySession(sessionId)
    if (!worker || worker.status === 'removed' || this.closed) return
    const restarted = this.restarting.delete(worker.id)
    const stopped = this.stopping.delete(worker.id) || restarted
    const sent = this.turnReports.get(worker.id)
    this.turnReports.delete(worker.id)
    // Progress notes the Router has not read yet are stale once the turn ends, unless they
    // carry artifacts: those reach the Router whatever the final report holds or if it fails.
    this.inbox.settle(worker.routerId, (e) => disposableProgress(e, worker.id), 'superseded')
    if (outcome.status === 'completed') {
      // The report tool is the main channel; the final message is read only when it was not called.
      const parsed = sent
        ? { report: sent, degraded: false }
        : parseReport(outcome.structured, outcome.text)
      const { degraded } = parsed
      // The report tool's previews were checked when it was called; a final message's are checked here.
      const report = sent ? sent : this.keepFinalPreviews(worker, parsed.report)
      // A report the Router has not seen yet is replaced, not stacked (RFC 8, rule 5).
      if (worker.status === 'reported')
        this.inbox.settle(
          worker.routerId,
          (e) => e.kind === 'worker_report' && e.workerId === worker.id,
          'superseded'
        )
      // The history is merged before `report` is replaced: a worker saved before it kept a
      // list reads its old previews from the report this one replaces.
      this.rememberPreviews(worker, report.artifacts)
      worker.report = report
      worker.reportedThrough = outcome.lastItemId ?? null
      worker.degraded = degraded
      worker.status = 'reported'
      const event = this.event('worker_report', worker)
      if (report.status === 'done') worker.completedAt = event.at
      this.inbox.add(worker.routerId, { ...event, report })
    } else if (!(restarted && outcome.status === 'interrupted')) {
      const event = this.endRun(worker, outcome.status === 'interrupted' ? 'stopped' : 'failed')
      this.inbox.add(worker.routerId, event, !stopped)
    }
    // What the user wrote during the turn, and any Router follow-up, runs next.
    if (!stopped || restarted) flushPending(worker)
    if (worker.next !== null) worker.status = 'queued'
    this.save(worker)
    this.schedule()
  }

  /** Follows task and connection events: approvals, removed tasks, and agents coming online. */
  observe(event: AppEvent): void {
    if (this.closed) return
    if (
      event.type === 'connection' ||
      event.type === 'claude-connection' ||
      event.type === 'cursor-connection' ||
      event.type === 'antigravity-connection'
    ) {
      if (event.connection.status === 'ready') this.schedule()
      return
    }
    if (event.type === 'removed') {
      const worker = this.bySession(event.sessionId)
      if (!worker || worker.status === 'removed') return
      worker.status = 'removed'
      this.save(worker)
      this.inbox.settle(
        worker.routerId,
        (e) => 'workerId' in e && e.workerId === worker.id,
        'dropped'
      )
      const removed = (branch: string | null) => {
        if (this.closed) return
        this.inbox.add(worker.routerId, { ...this.event('worker_removed', worker), branch })
      }
      if (worktreeOf(worker)) void this.release(worker).then(removed)
      else removed(null)
      this.schedule()
      return
    }
    if (event.type !== 'session') return
    const worker = this.bySession(event.session.id)
    // Only a turn in flight moves between running and waiting. A session event that arrives
    // after the turn settled must not bring the worker back to running: nothing would settle
    // it again, and it would stay stuck there.
    if (!worker || !activeWorker(worker)) return
    const { session } = event
    if (session.status === 'waiting' && worker.status !== 'waiting') {
      worker.status = 'waiting'
      this.save(worker)
      const request = session.requests.find((r) => r.status === 'pending')
      // The user sees the request directly, so the Router only reads about it on its next batch.
      this.inbox.add(
        worker.routerId,
        {
          ...this.event('worker_waiting', worker),
          detail: request ? request.title || request.kind : ''
        },
        false
      )
    } else if (session.status === 'running' && worker.status !== 'running') {
      // An answered request lets the turn go on.
      worker.status = 'running'
      this.save(worker)
    }
  }

  /**
   * Forgets a deleted thread's workers and returns their ids. Their sessions are removed
   * and their worktrees released the same way as a removed worker's: commits on a branch
   * and uncommitted changes are kept.
   */
  dropThread(routerId: string): string[] {
    const own = this.list(routerId).sort((a, b) => a.id.localeCompare(b.id))
    for (const worker of own) {
      // Gone from the map first, so the `removed` event below finds no worker to update.
      this.workers.delete(worker.id)
      this.stopping.delete(worker.id)
      this.turnReports.delete(worker.id)
    }
    for (const worker of own) {
      if (worker.status !== 'removed') this.host.remove(worker.sessionId)
      void this.release(worker, false)
    }
    const ids = own.map((w) => w.id)
    // A deleted thread's previews go with it; nothing else links to them.
    void this.artifacts?.remove(ids)
    return ids
  }

  /**
   * Merges a report's checked previews into the worker's list (`mergePreviews`), so every
   * preview it reported stays openable. Always writes the list, even with nothing to add,
   * so a worker saved before the list existed keeps its old report's previews from now on.
   * Call it before replacing `worker.report`. True when the stored list changed.
   */
  private rememberPreviews(worker: RouterWorker, artifacts: readonly WorkerArtifact[]): boolean {
    const added = previewsIn(artifacts)
    if (!added.length && worker.previews) return false
    worker.previews = mergePreviews(previewsOf(worker), added)
    return true
  }

  /** A report tool call with its previews checked; a bad preview comes back for the agent to fix. */
  private checkToolPreviews(
    worker: RouterWorker,
    report: WorkerReport
  ): { ok: true; report: WorkerReport } | { ok: false; text: string } {
    for (const [index, artifact] of report.artifacts.entries()) {
      if (artifact.kind !== 'app') continue
      const problem = this.appProblem(artifact.ref)
      if (problem) return { ok: false, text: `Invalid report. artifacts.${index}: ${problem}` }
    }
    if (this.artifacts) return this.artifacts.checkReport(worker.id, report, true)
    if (!report.artifacts.some((a) => a.kind === 'preview')) return { ok: true, report }
    return {
      ok: false,
      text: 'Invalid report. This task cannot report previews. Report the file as a file artifact instead.'
    }
  }

  /** A final-message report, which cannot be sent back: a bad preview stays as a file artifact. */
  private keepFinalPreviews(worker: RouterWorker, report: WorkerReport): WorkerReport {
    // An app that is missing or did not build becomes a note saying so, for the Router.
    const apps: WorkerReport = {
      ...report,
      artifacts: report.artifacts.map((a) => {
        if (a.kind !== 'app') return a
        const problem = this.appProblem(a.ref)
        return problem ? { kind: 'note', ref: problem } : a
      })
    }
    if (this.artifacts) return this.artifacts.checkReport(worker.id, apps, false).report
    return {
      ...apps,
      artifacts: apps.artifacts.map((a) =>
        a.kind === 'preview' ? { kind: 'file', ref: a.ref } : a
      )
    }
  }

  private appProblem(appId: string): string | null {
    if (!this.miniapps) return 'This task cannot report mini apps.'
    return this.miniapps.reportProblem(appId)
  }

  close(): void {
    this.closed = true
    if (this.sweepTimer) clearInterval(this.sweepTimer)
    this.sweepTimer = null
  }

  /**
   * Parks the worktrees of workers that finished longer ago than the user's cleanup
   * setting: their folders go, their branches stay, and the next turn checks them out
   * again. Returns the ids of the workers whose worktree was parked.
   */
  async sweepWorktrees(now = Date.now()): Promise<string[]> {
    if (this.closed) return []
    const days = this.host.settings().router.worktreeCleanupDays ?? DEFAULT_WORKTREE_CLEANUP_DAYS
    const cutoff = now - days * DAY_MS
    return this.parkAll((worker) => this.lastUsed(worker) <= cutoff)
  }

  /** Parks the finished workers' worktrees of threads the user just archived. */
  parkThreads(routerIds: readonly string[], now = Date.now()): Promise<string[]> {
    const threads = new Set(routerIds)
    return this.parkAll(
      (worker) => threads.has(worker.routerId) && now - this.lastUsed(worker) >= ARCHIVE_GRACE_MS
    )
  }

  private lastUsed(worker: RouterWorker): number {
    return Math.max(Date.parse(worker.updatedAt) || 0, this.touched.get(worker.id) ?? 0)
  }

  /** One worktree at a time, each checked again just before it goes. */
  private async parkAll(due: (worker: RouterWorker) => boolean): Promise<string[]> {
    const candidates = [...this.workers.values()]
      .filter((w) => this.parkable(w) && due(w))
      .sort((a, b) => a.id.localeCompare(b.id))
    const parked: string[] = []
    for (const worker of candidates) {
      if (!this.parkable(worker) || !due(worker)) continue
      if (await this.park(worker)) parked.push(worker.id)
    }
    return parked
  }

  private parkable(worker: RouterWorker): boolean {
    const tree = worktreeOf(worker)
    return (
      !this.closed &&
      tree?.state === 'active' &&
      FINISHED_STATUSES.has(worker.status) &&
      !this.parking.has(worker.id)
    )
  }

  private park(worker: RouterWorker): Promise<boolean> {
    const tree = worktreeOf(worker)
    if (!tree) return Promise.resolve(false)
    // Set before the first await, so a turn that starts from here on waits for it.
    const run = this.workspaces
      .park(tree)
      .then(
        (result) => result === 'parked',
        () => false
      )
      .finally(() => this.parking.delete(worker.id))
    this.parking.set(worker.id, run)
    return run
  }

  private canStart(worker: RouterWorker): boolean {
    if (!this.host.providerReady(worker.provider)) return false
    const active = [...this.workers.values()].filter(activeWorker)
    if (active.length >= WORKER_LIMIT) return false
    // A worktree is this worker's alone; only writers sharing the checkout wait for each other.
    if (worker.permission === 'read-only' || worktreeOf(worker)) return true
    // Workspace tasks are unrelated to each other and keep to their own subfolders.
    if (worker.projectId === null) return true
    // Threads share projects, so this compares the project, not the thread.
    return !active.some(
      (w) => w.projectId === worker.projectId && w.permission !== 'read-only' && !worktreeOf(w)
    )
  }

  /**
   * Cleans up a removed worker's worktree. Returns the branch when it holds
   * work the user's checkout does not have yet. A worktree with uncommitted
   * changes is kept until the user discards it; a failed cleanup stays
   * `active` and runs again on the next start.
   */
  private async release(worker: RouterWorker, persist = true): Promise<string | null> {
    const tree = worktreeOf(worker)
    if (!tree || tree.state !== 'active') return null
    try {
      const result = await this.workspaces.release(tree, false, this.projectSettings(worker).git)
      tree.state = result.worktree === 'kept' ? 'kept' : 'released'
      if (persist) this.save(worker)
      return result.branch === 'kept' ? tree.branch : null
    } catch {
      return null
    }
  }

  /** Startup: prunes registrations of deleted worktrees and finishes interrupted cleanups. */
  private async recover(): Promise<void> {
    const trees = [...this.workers.values()].map((w) => worktreeOf(w)).filter((t) => t !== null)
    for (const repo of [...new Set(trees.map((t) => t.repo))].sort())
      await this.workspaces.prune(repo).catch(() => {})
    for (const worker of [...this.workers.values()].sort((a, b) => a.id.localeCompare(b.id)))
      if (worker.status === 'removed') await this.release(worker)
  }

  /**
   * Sends the first turn. Returns false when it could not start; `notify` adds a
   * worker_failed event unless the task service already reported the failure.
   */
  private async start(worker: RouterWorker, notify: boolean): Promise<boolean> {
    worker.status = 'starting'
    this.save(worker)
    if (worker.provider === 'codex') {
      const now = Date.now()
      const at = Math.max(now, this.nextCodexStart)
      this.nextCodexStart = at + this.codexStartGapMs
      if (at > now) await sleep(at - now)
      // Removed while waiting.
      if (this.closed || this.status(worker) !== 'starting') return true
    }
    const attachments = worker.nextAttachments ?? []
    // A message of files alone leaves `next` empty; the goal is only the first turn's text.
    const text = worker.next ?? (attachments.length ? '' : worker.goal)
    const author = worker.nextFromUser ? 'user' : undefined
    clearQueue(worker)
    this.turnReports.delete(worker.id)
    try {
      await this.host.send({
        sessionId: worker.sessionId,
        commandId: crypto.randomUUID(),
        text,
        ...(attachments.length ? { attachments } : {}),
        ...(author ? { author } : {})
      })
    } catch {
      // The task service settles turns that got far enough to start.
      if (worker.status === 'starting') {
        const event = this.endRun(worker, 'failed')
        this.save(worker)
        if (notify) this.inbox.add(worker.routerId, event)
      }
      return false
    }
    if (worker.status === 'starting') {
      worker.status = 'running'
      this.save(worker)
    }
    return true
  }

  /**
   * The named project, else the parent's, else the thread's default; null runs
   * the task in the workspace folder. Having a single project does not make it
   * the default: unrelated tasks stay out of it.
   */
  private projectFor(defaultProjectId: string | null, input: DispatchTaskInput): Project | null {
    const projects = this.host.projects()
    const wanted = input.project?.toLocaleLowerCase()
    if (wanted) {
      const matches = projects.filter(
        (p) => p.id === input.project || p.name.toLocaleLowerCase() === wanted
      )
      if (matches.length === 1) return matches[0]
      if (!matches.length && wanted === WORKSPACE_PROJECT) return null
      const names = [...projects.map((p) => p.name).sort((a, b) => a.localeCompare(b))]
      throw new RouterToolError(
        'project_required',
        matches.length
          ? 'Several projects have this name. Use the project ID from the batch.'
          : `There is no such project. Use one of: ${[...names, WORKSPACE_PROJECT].join(', ')}.`
      )
    }
    const parent = input.parent ? this.workers.get(input.parent) : undefined
    const fallback = parent ? parent.projectId : defaultProjectId
    return projects.find((p) => p.id === fallback) ?? null
  }
  /** A worker this Router may build on: its own, or one the user forwarded to this thread. */
  private parentFor(routerId: string, workerId: string): RouterWorker {
    const worker = this.workers.get(workerId)
    const forwarded =
      worker &&
      worker.routerId !== routerId &&
      this.store
        .workerEvents(routerId, workerId, FORWARD_LOOKBACK)
        .some((e) => e.kind === 'forwarded')
    if (!forwarded) return this.owned(routerId, workerId)
    if (worker.status === 'removed')
      throw new RouterToolError('worker_closed', 'The user removed this worker.')
    return worker
  }
  private parentBranch(parent: RouterWorker | null, repo: WorktreeRepo | null): string {
    const tree = parent ? worktreeOf(parent) : null
    if (!repo || tree?.repo !== repo.repo)
      throw new RouterToolError(
        'invalid_request',
        'Base parent needs a parent worker with a branch in this project.'
      )
    return tree.branch
  }

  private endRun(worker: RouterWorker, status: 'failed' | 'stopped') {
    worker.status = status
    const event = this.event(status === 'failed' ? 'worker_failed' : 'worker_stopped', worker)
    worker.completedAt = event.at
    return event
  }
  private event<K extends Exclude<InboxEventBody['kind'], 'user_message' | 'forwarded'>>(
    kind: K,
    worker: RouterWorker
  ): { kind: K; at: string; workerId: string; goal: string } {
    return { kind, at: new Date().toISOString(), workerId: worker.id, goal: worker.goal }
  }
  /** A worker of this Router that can still take instructions. */
  private owned(routerId: string, workerId: string): RouterWorker {
    const worker = this.workers.get(workerId)
    if (!worker || worker.routerId !== routerId)
      throw new RouterToolError('worker_not_found', `No worker ${workerId} in this thread.`)
    if (worker.status === 'removed')
      throw new RouterToolError('worker_closed', 'The user removed this worker.')
    return worker
  }
  /** Reads the status afresh after an await, where TypeScript keeps an older narrowing. */
  private status(worker: RouterWorker): RouterWorker['status'] {
    return worker.status
  }
  bySession(sessionId: string): RouterWorker | undefined {
    for (const worker of this.workers.values()) if (worker.sessionId === sessionId) return worker
    return undefined
  }
  private save(worker: RouterWorker): void {
    if (this.closed) return
    // A resolved worker that runs again settles anew; its next report decides whether it waits.
    if (worker.resolved && !isResolvable(worker)) delete worker.resolved
    worker.updatedAt = new Date().toISOString()
    this.store.saveWorker(worker)
    this.emit(worker)
  }
}
