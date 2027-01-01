import {
  type AgentRequest,
  isFullSession,
  isOpenRequest,
  type Router,
  type SessionEntry,
  type SessionItem
} from '@owlto/sdk/shared/app'
import type { RouterWorker } from '@owlto/sdk/shared/router'
import { isInPlay, workerState, workerTone } from '@owlto/sdk/shared/worker-map'
import { useTranslation } from 'react-i18next'

export type { WorkerState, WorkerTone } from '@owlto/sdk/shared/worker-map'
export { workerState, workerTone }
export const workerTitle = (worker: RouterWorker): string =>
  worker.title ?? worker.goal.split('\n')[0]
export const isWorking = (worker: RouterWorker): boolean => workerState(worker) === 'running'
/** Waiting on the user: an approval, or a report that asked for a decision. */
export const isWaitingOnUser = (worker: RouterWorker): boolean => workerTone(worker) === 'wait'
export const canStop = (worker: RouterWorker): boolean =>
  ['queued', 'starting', 'running', 'waiting'].includes(worker.status)
export const openRequests = (session?: SessionEntry): AgentRequest[] =>
  session?.requests.filter(isOpenRequest) ?? []
export const byAge = (a: RouterWorker, b: RouterWorker): number =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
/** Open-ended work first, then newest first: what a picker should reach for. */
export const byRelevance = (a: RouterWorker, b: RouterWorker): number =>
  Number(isInPlay(b)) - Number(isInPlay(a)) || byAge(b, a)

export type LiveLine = { text: string; mono: boolean }
const firstLine = (text: string) => text.trim().split('\n')[0]
function itemLine(item: SessionItem): LiveLine | null {
  if (item.kind === 'command') return item.text ? { text: firstLine(item.text), mono: true } : null
  if (item.kind === 'files') return item.text ? { text: firstLine(item.text), mono: true } : null
  if (item.kind === 'assistant' || item.kind === 'plan' || item.kind === 'reasoning')
    return item.text ? { text: firstLine(item.text), mono: false } : null
  return null
}
/** What a worker is doing right now, in one line: its open request or its latest activity. */
export function liveLine(session?: SessionEntry): LiveLine | null {
  const [request] = openRequests(session)
  if (request?.title) return { text: firstLine(request.title), mono: request.kind === 'command' }
  // Runs for every node on each streamed delta, so it walks back without copying the list.
  const items = session && isFullSession(session) ? session.items : []
  for (let i = items.length - 1; i >= 0; i--) {
    const line = itemLine(items[i])
    if (line) return line
  }
  return null
}
/** Removes Markdown a one-line preview cannot show, keeping a worker link's title. */
/** Most recently active first. */
export const byRecent = (a: Router, b: Router) =>
  b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)
/** A channel shows as `#name` wherever threads are listed, such as Settings → Archives. */
export const threadTitle = (thread: Router, untitled: string) =>
  thread.channel ? `#${thread.channel.name}` : (thread.title ?? untitled)
/** The label for a thread with no message yet. */
export function useThreadTitle(): string {
  return useTranslation().t('thread.untitled')
}
export function plainLine(text: string): string {
  return (
    text
      .trim()
      .split('\n')
      .at(-1)
      ?.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[`*_]/g, '') ?? ''
  )
}
const MINUTE = 60_000
/** Whole units only: a map full of ticking seconds would read as noise. */
export function elapsed(from: string, now: number): { unit: 'm' | 'h'; value: number } {
  const minutes = Math.max(1, Math.round((now - Date.parse(from)) / MINUTE))
  return minutes < 60
    ? { unit: 'm', value: minutes }
    : { unit: 'h', value: Math.round(minutes / 60) }
}
const HUES = 4
/**
 * The project's chosen palette color, or one stable across restarts and added
 * projects, so a project keeps its color.
 */
export function projectHue(projectId: string, color: number | null = null): string {
  if (color) return `var(--owl-hue-${color})`
  let sum = 0
  for (const char of projectId) sum += char.charCodeAt(0)
  return `var(--owl-hue-${(sum % HUES) + 1})`
}
