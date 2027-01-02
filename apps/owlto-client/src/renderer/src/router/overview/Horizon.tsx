import {
  type PointerEvent,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'
import { layDune, periodAt, periodDays, spanOf, xOf } from './dune'
import { FLIGHT_MS } from './flight'
import {
  countProjects,
  type DayRange,
  daysAgo,
  type HistoryItem,
  type PeriodSummary,
  summarize
} from './history'
import { type HorizonFrame, paintFrame, paintHeap } from './horizon-paint'
import type { Labels } from './labels'
import { resolveColors, useThemeVersion } from './theme'
import { useCalm } from './useCalm'
import { useSize } from './useSize'
import { hueOf, hueStyle, ProjectTag } from './Where'

/** Room under the ground for the dates, and above the heap for the line of totals. */
const AXIS = 24
const HEADROOM = 34
/** Projects named beside the total; the history's own filter lists them all. */
const LEGEND = 5
/** Idle light needs fewer frames than a pointer or a falling grain. */
const IDLE_FRAME_MS = 40

/** Dates closer together than this would run into each other. */
const TICK_GAP = 64
const TICKS = [
  { days: 7, label: 'week' },
  { days: 30, label: 'month' },
  { days: 91, label: 'quarter' },
  { days: 182, label: 'half' },
  { days: 365, label: 'year', count: 1 },
  { days: 730, label: 'year', count: 2 }
] as const

export type HorizonHandle = {
  /** Where a finished task's grain starts to fall, in window coordinates. */
  landing(id: string): { x: number; y: number } | null
}

function PeriodTip({
  summary,
  title,
  labels,
  left,
  width
}: {
  summary: PeriodSummary
  title: string
  labels: Labels
  left: number
  width: number
}) {
  const { t } = useTranslation()
  const total = { count: summary.count, total: labels.number(summary.count) }
  return (
    <div
      className="overview-tip"
      aria-hidden
      style={{
        // Kept inside the page: the tip slides along its own width as it nears an edge.
        left,
        transform: `translateX(${-Math.round((left / Math.max(1, width)) * 100)}%)`
      }}
    >
      <header>
        <b>{title}</b>
        <span>{t('overview.tasks', total)}</span>
      </header>
      {summary.count ? (
        <>
          <div className="overview-tip-share">
            {summary.projects.map(({ project, count }) => (
              <i key={project.key} style={{ ...hueStyle(project), flexGrow: count }} />
            ))}
          </div>
          <ul className="overview-tip-projects">
            {summary.projects.slice(0, 4).map(({ project, percent }) => (
              <li key={project.key}>
                <ProjectTag project={project} />
                <span>{percent}%</span>
              </li>
            ))}
          </ul>
          <ul className="overview-tip-latest">
            {summary.latest.map((item) => (
              <li key={item.worker.id}>{item.title}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}

/**
 * Finished work as the ground under everything: a grain per task in its project's color,
 * newest on the right. Pointing at a stretch sums it up; a click opens its history.
 */
export function Horizon({
  items,
  today,
  labels,
  project,
  opened,
  handle,
  onProject,
  onOpen
}: {
  items: HistoryItem[]
  today: number
  labels: Labels
  /** The project that stands out; the others fade. */
  project: string | null
  /** The stretch the open history shows. */
  opened: DayRange | null
  handle: RefObject<HorizonHandle | null>
  onProject(key: string | null): void
  onOpen(range: DayRange | null): void
}) {
  const { t } = useTranslation()
  const field = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { width, height } = useSize(field)
  const calm = useCalm()
  const theme = useThemeVersion()
  const ground = height - AXIS
  const [hovered, setHovered] = useState<{ newest: number; oldest: number } | null>(null)

  const dune = useMemo(
    () =>
      layDune(
        items.map((item) => ({
          id: item.worker.id,
          position: daysAgo(item, today),
          day: Math.max(0, today - item.day),
          project: item.project.key
        })),
        width,
        ground - HEADROOM
      ),
    [items, today, width, ground]
  )
  const span = useMemo(
    () => spanOf(items.length ? Math.max(0, today - items[items.length - 1].day) : 0),
    [items, today]
  )
  const projects = useMemo(() => countProjects(items), [items])

  // Work that finishes while the page is open falls into place; what was there just lies.
  const falling = useRef(new Map<string, number>())
  const known = useRef<{ ids: Set<string>; laid: boolean }>({ ids: new Set(), laid: false })
  useLayoutEffect(() => {
    const ids = new Set(items.map((item) => item.worker.id))
    const { ids: before, laid } = known.current
    const fresh = [...ids].filter((id) => !before.has(id))
    // A device coming online brings its whole past at once, which is not news.
    if (laid && !calm && fresh.length <= 3)
      for (const id of fresh) {
        const item = items.find((entry) => entry.worker.id === id)
        if (item && Date.now() - item.at > 60_000) continue
        // It waits for the light that flies over from its task.
        falling.current.set(id, performance.now() + FLIGHT_MS)
      }
    known.current = { ids, laid: laid || ids.size > 0 }
  }, [items, calm])

  useImperativeHandle(handle, () => ({
    landing: (id) => {
      const spot = dune.grains.find((entry) => entry.id === id)
      const box = canvas.current?.getBoundingClientRect()
      return spot && box ? { x: box.x + spot.x, y: box.y } : null
    }
  }))

  const hot = useMemo(() => {
    const period =
      hovered ??
      (opened ? { newest: Math.max(0, today - opened.last), oldest: today - opened.first } : null)
    return period
      ? {
          ...period,
          left: xOf(period.oldest + 1, width, span),
          right: xOf(period.newest, width, span)
        }
      : null
  }, [hovered, opened, today, width, span])
  const hotRef = useRef(hot)
  hotRef.current = hot
  const redraw = useRef<() => void>(() => {})

  // biome-ignore lint/correctness/useExhaustiveDependencies: `theme` changes what the colors resolve to.
  useEffect(() => {
    const element = canvas.current
    const g = element?.getContext('2d')
    if (!element || !g || !field.current || !width || ground <= 0) return
    const ratio = Math.min(2, devicePixelRatio || 1)
    element.width = Math.round(width * ratio)
    element.height = Math.round(height * ratio)
    const [ink, ...hues] = resolveColors(field.current, [
      'var(--color-foreground)',
      ...projects.map((entry) => hueOf(entry.project))
    ])
    const frame: HorizonFrame = {
      width,
      height,
      ground,
      ratio,
      grains: dune.grains,
      colors: new Map(projects.map((entry, i) => [entry.project.key, hues[i]])),
      ink,
      dark: document.documentElement.dataset.theme === 'dark',
      project,
      hot: null,
      span,
      falling: falling.current
    }
    let heap = paintHeap(frame)
    let request = 0
    let drawnAt = 0
    const draw = (now: number) => {
      frame.hot = hotRef.current
      drawnAt = now
      if (paintFrame(g, heap, frame, now, calm)) heap = paintHeap(frame)
    }
    const loop = (now: number) => {
      request = requestAnimationFrame(loop)
      const lively = frame.hot !== hotRef.current || frame.falling.size > 0
      if (lively || now - drawnAt >= IDLE_FRAME_MS) draw(now)
    }
    draw(performance.now())
    redraw.current = () => {
      if (calm) draw(performance.now())
    }
    // With less motion the ground is a still picture, drawn again only when it changes.
    if (!calm && frame.grains.length) request = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(request)
      redraw.current = () => {}
    }
  }, [dune, projects, project, width, height, ground, span, calm, theme])
  // biome-ignore lint/correctness/useExhaustiveDependencies: draws the new stretch when nothing is playing.
  useEffect(() => redraw.current(), [hot])

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!items.length) return
    const x = event.clientX - event.currentTarget.getBoundingClientRect().x
    const next = periodAt(x, width, span)
    setHovered((current) =>
      current?.newest === next.newest && current.oldest === next.oldest ? current : next
    )
  }
  const summary = useMemo(
    () =>
      hovered
        ? summarize(
            project ? items.filter((item) => item.project.key === project) : items,
            periodDays(hovered, today)
          )
        : null,
    [hovered, items, project, today]
  )
  const finishedToday = useMemo(() => {
    const older = items.findIndex((item) => item.day < today)
    return older < 0 ? items.length : older
  }, [items, today])
  let last = width
  const ticks = TICKS.filter((tick) => {
    const x = xOf(tick.days, width, span)
    if (tick.days > span * 0.94 || last - x < TICK_GAP) return false
    last = x
    return true
  })

  return (
    <footer className="overview-horizon">
      <div className="overview-totals">
        {items.length ? (
          <button
            type="button"
            className="overview-total"
            aria-haspopup="dialog"
            aria-label={`${t('overview.openHistory')}: ${t('overview.finished', {
              count: items.length,
              total: labels.number(items.length)
            })}`}
            onClick={() => onOpen(null)}
          >
            <b>
              {t('overview.finished', {
                count: items.length,
                total: labels.number(items.length)
              })}
            </b>
            <span>{t('overview.finishedToday', { count: finishedToday })}</span>
          </button>
        ) : (
          <p>{t('overview.noHistory')}</p>
        )}
        {projects.length > 1 ? (
          <div className="overview-legend">
            {projects.slice(0, LEGEND).map(({ project: entry }) => (
              <button
                key={entry.key}
                type="button"
                aria-pressed={project === entry.key}
                style={hueStyle(entry)}
                onClick={() => onProject(project === entry.key ? null : entry.key)}
              >
                <ProjectTag project={entry} />
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="overview-field" ref={field}>
        <canvas
          ref={canvas}
          aria-hidden
          data-empty={!items.length || undefined}
          onPointerMove={point}
          onPointerLeave={() => setHovered(null)}
          onClick={() => {
            if (!hovered) return
            onOpen(periodDays(hovered, today))
            setHovered(null)
          }}
        />
        {items.length ? (
          <div className="overview-axis" aria-hidden>
            <span style={{ right: 0 }}>{t('overview.today')}</span>
            {ticks.map((tick) => (
              <span
                key={tick.days}
                style={{ left: xOf(tick.days, width, span), transform: 'translateX(-50%)' }}
              >
                {t(
                  `overview.axis.${tick.label}`,
                  'count' in tick ? { count: tick.count } : undefined
                )}
              </span>
            ))}
          </div>
        ) : null}
        {summary && hovered && hot ? (
          <PeriodTip
            summary={summary}
            title={labels.range(periodDays(hovered, today), today)}
            labels={labels}
            left={(hot.left + hot.right) / 2}
            width={width}
          />
        ) : null}
      </div>
    </footer>
  )
}
