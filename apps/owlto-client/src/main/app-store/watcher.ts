import type { AppSettings } from '../../shared/app.js'
import {
  ASC_POLL_MS,
  type AscBuild,
  type AscBuildProcessing,
  type AscVersionState
} from '../../shared/app-store.js'
import type { AscStatus } from './service.js'

/** Reviews at or below this rating are worth a notification. */
const LOW_RATING = 2
const BODY_LIMIT = 160

/** What a poll remembers about one app. */
export type AscSeen = {
  builds: Map<string, AscBuildProcessing>
  versions: Map<string, AscVersionState>
  reviews: Set<string>
}

export type AscChange =
  | { kind: 'build_ready'; build: string }
  | { kind: 'build_failed'; build: string }
  | { kind: 'version_state'; version: string; state: AscVersionState }
  | { kind: 'low_review'; rating: number; title: string }

export function seenOfStatus(status: AscStatus): AscSeen {
  return {
    builds: new Map(status.builds.map((build) => [build.id, build.processing])),
    versions: new Map(status.versions.map((version) => [version.id, version.state])),
    reviews: new Set(status.reviews.map((review) => review.id))
  }
}

const buildName = (build: AscBuild) =>
  build.version ? `${build.version} (${build.buildNumber})` : build.buildNumber

/**
 * What changed since the last poll that the user wants to hear about. The first poll only sets
 * the baseline, so opening the app never replays old news.
 */
export function appStoreChanges(previous: AscSeen | undefined, next: AscStatus): AscChange[] {
  if (!previous) return []
  const changes: AscChange[] = []
  for (const build of next.builds) {
    if (previous.builds.get(build.id) !== 'processing') continue
    if (build.processing === 'valid') changes.push({ kind: 'build_ready', build: buildName(build) })
    else if (build.processing === 'failed' || build.processing === 'invalid')
      changes.push({ kind: 'build_failed', build: buildName(build) })
  }
  for (const version of next.versions) {
    const before = previous.versions.get(version.id)
    if (before !== undefined && before !== version.state)
      changes.push({ kind: 'version_state', version: version.versionString, state: version.state })
  }
  for (const review of next.reviews) {
    if (previous.reviews.has(review.id) || review.rating > LOW_RATING) continue
    changes.push({ kind: 'low_review', rating: review.rating, title: review.title || review.body })
  }
  return changes
}

const STATE_COPY: Record<AppSettings['language'], Record<AscVersionState, string>> = {
  en: {
    preparing: 'is back to preparing',
    waiting_for_review: 'is waiting for review',
    in_review: 'is in review',
    rejected: 'was rejected',
    awaiting_release: 'was approved and is ready to release',
    pending_release: 'was approved',
    live: 'is on the App Store',
    removed: 'was removed from sale',
    other: 'changed status'
  },
  'zh-CN': {
    preparing: '回到了准备中',
    waiting_for_review: '正在等待审核',
    in_review: '正在审核',
    rejected: '被拒了',
    awaiting_release: '已通过审核，等你发布',
    pending_release: '已通过审核',
    live: '已上架 App Store',
    removed: '已下架',
    other: '状态有变化'
  }
}

const COPY = {
  en: {
    buildReady: (build: string) => `Build ${build} is ready`,
    buildFailed: (build: string) => `Build ${build} failed processing`,
    version: (version: string, state: string) => `Version ${version} ${state}`,
    review: (rating: number) => `New ${rating}-star review`,
    more: (count: number) => ` (+${count} more)`
  },
  'zh-CN': {
    buildReady: (build: string) => `构建 ${build} 已处理完成`,
    buildFailed: (build: string) => `构建 ${build} 处理失败`,
    version: (version: string, state: string) => `版本 ${version} ${state}`,
    review: (rating: number) => `收到一条 ${rating} 星评价`,
    more: (count: number) => `（还有 ${count} 条）`
  }
} as const

/** One notification for a poll's changes: the first change, and how many more there are. */
export function changeNotice(
  appName: string,
  changes: AscChange[],
  language: AppSettings['language']
): { title: string; body: string } | null {
  const [first] = changes
  if (!first) return null
  const copy = COPY[language] ?? COPY.en
  let body: string
  if (first.kind === 'build_ready') body = copy.buildReady(first.build)
  else if (first.kind === 'build_failed') body = copy.buildFailed(first.build)
  else if (first.kind === 'version_state')
    body = copy.version(first.version, (STATE_COPY[language] ?? STATE_COPY.en)[first.state])
  else {
    const title = first.title.replace(/\s+/g, ' ').trim()
    body = `${copy.review(first.rating)}${title ? `: ${title}` : ''}`
  }
  if (body.length > BODY_LIMIT) body = `${body.slice(0, BODY_LIMIT - 1)}…`
  if (changes.length > 1) body += copy.more(changes.length - 1)
  return { title: appName, body }
}

export type AppStoreWatcherDeps = {
  watched(): { id: string }[]
  status(projectId: string): Promise<AscStatus>
  language(): AppSettings['language']
  /** Shows a system notification; a click opens the project's App Store panel. */
  notify(projectId: string, notice: { title: string; body: string }): void
  /** Tells the window, so the App Store tab can show that something is new. */
  changed(projectId: string): void
}

/**
 * Reads each watched app's status every few minutes and notifies about builds that finish
 * processing, review state changes, and new low ratings. Failures are skipped quietly; the
 * panel shows them when the user looks.
 */
export class AppStoreWatcher {
  private readonly seen = new Map<string, AscSeen>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private closed = false
  private running = false

  constructor(private readonly deps: AppStoreWatcherDeps) {}

  start(): void {
    if (this.closed || this.timer) return
    this.timer = setTimeout(() => void this.loop(), 0)
  }

  close(): void {
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private async loop(): Promise<void> {
    await this.tick().catch(() => {})
    if (!this.closed) this.timer = setTimeout(() => void this.loop(), ASC_POLL_MS)
  }

  /** One poll. Public for tests. */
  async tick(): Promise<void> {
    if (this.running || this.closed) return
    this.running = true
    try {
      const watched = this.deps.watched()
      const ids = new Set(watched.map((project) => project.id))
      // A project turned off and on again starts from a fresh baseline.
      for (const id of [...this.seen.keys()]) if (!ids.has(id)) this.seen.delete(id)
      for (const project of watched) {
        const status = await this.deps.status(project.id).catch(() => null)
        if (!status) continue
        const changes = appStoreChanges(this.seen.get(project.id), status)
        this.seen.set(project.id, seenOfStatus(status))
        if (!changes.length) continue
        this.deps.changed(project.id)
        const notice = changeNotice(status.app.appName, changes, this.deps.language())
        if (notice) this.deps.notify(project.id, notice)
      }
    } finally {
      this.running = false
    }
  }
}
