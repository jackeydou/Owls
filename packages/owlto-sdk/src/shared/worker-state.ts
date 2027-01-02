import type { RouterWorker } from './router.js'

const running = (w: RouterWorker) =>
  w.status === 'starting' || w.status === 'running' || w.status === 'waiting'
const undecided = (w: RouterWorker) =>
  (w.status === 'reported' || w.status === 'idle') &&
  (w.report?.status === 'blocked' || w.report?.status === 'needs_input')
/** Failed or undecided work: it stays in play until the user resolves it or it runs again. */
export const isResolvable = (w: RouterWorker) => w.status === 'failed' || undecided(w)
/**
 * Failed or undecided work the user marked as handled. The flag outlives the state it was
 * set for only until the worker runs again, so it is read together with `isResolvable`.
 */
export const isResolved = (w: RouterWorker) => w.resolved === true && isResolvable(w)
/** Work still moving or stuck on someone. Failed and undecided work folds away only once resolved. */
export const isInPlay = (w: RouterWorker) =>
  running(w) || w.status === 'queued' || (isResolvable(w) && !w.resolved)

export type WorkerState =
  | 'queued'
  | 'running'
  | 'waiting'
  | 'done'
  | 'blocked'
  | 'needs_input'
  | 'progress'
  | 'stopped'
  | 'failed'
  | 'resolved'
/** Status colors. Project branches use their own hues, so these always mean state. */
export type WorkerTone = 'run' | 'wait' | 'bad' | 'queue' | 'done'

/**
 * One state per worker: `idle` is `reported` after the Router read it, so both show the
 * report. Work the user resolved shows as resolved everywhere, so it stops asking for them.
 */
export function workerState(worker: RouterWorker): WorkerState {
  if (isResolved(worker)) return 'resolved'
  switch (worker.status) {
    case 'queued':
      return 'queued'
    case 'starting':
    case 'running':
      return 'running'
    case 'waiting':
      return 'waiting'
    case 'failed':
      return 'failed'
    case 'stopped':
    case 'removed':
      return 'stopped'
    case 'reported':
    case 'idle':
      return worker.report?.status ?? 'done'
  }
}
const TONES: Record<WorkerState, WorkerTone> = {
  queued: 'queue',
  running: 'run',
  waiting: 'wait',
  blocked: 'wait',
  needs_input: 'wait',
  failed: 'bad',
  done: 'done',
  progress: 'done',
  stopped: 'done',
  resolved: 'done'
}
export const workerTone = (worker: RouterWorker): WorkerTone => TONES[workerState(worker)]
