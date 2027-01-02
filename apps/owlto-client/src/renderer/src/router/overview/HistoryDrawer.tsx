import { Button } from '@renderer/components/ui/button'
import { IconButton } from '@renderer/components/ui/icon-button'
import { LoaderIcon, SearchIcon, XIcon } from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import {
  type KeyboardEvent,
  type RefObject,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'
import { OwlAvatar } from '../../app/OwlAvatar'
import { openWorker } from '../open-worker'
import {
  countMonths,
  countProjects,
  DAY_HEIGHT,
  EMPTY_FILTER,
  filterHistory,
  type HistoryFilter,
  type HistoryItem,
  historyRows,
  ROW_HEIGHT,
  searchWords,
  visibleRows
} from './history'
import type { Labels } from './labels'
import { useOpening } from './useOpening'
import { DeviceTag, hueStyle, ProjectTag, useDeviceNames } from './Where'

/** A device's option value; null (this Mac) and "all" both need one of their own. */
const THIS_MAC = 'this-mac'
const ALL = 'all'

/** Text with the searched words marked. */
function Marked({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return text
  const escaped = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  let at = 0
  return text.split(new RegExp(`(${escaped.join('|')})`, 'gi')).map((part, index) => {
    const start = at
    at += part.length
    // `split` with a group alternates: text, match, text, match.
    return index % 2 ? <mark key={start}>{part}</mark> : part
  })
}

function HistoryRowButton({
  item,
  words,
  labels,
  top,
  busy,
  onOpen
}: {
  item: HistoryItem
  words: string[]
  labels: Labels
  top: number
  busy: boolean
  onOpen(): void
}) {
  return (
    <button
      type="button"
      className="overview-row"
      data-overview-id={item.worker.id}
      style={{ ...hueStyle(item.project), top, height: ROW_HEIGHT }}
      aria-busy={busy || undefined}
      onClick={onOpen}
    >
      <OwlAvatar speaker={item.worker.provider} />
      <span className="overview-row-text">
        <b>
          <Marked text={item.title} words={words} />
        </b>
        {item.summary ? (
          <span>
            <Marked text={item.summary} words={words} />
          </span>
        ) : null}
      </span>
      <span className="overview-where">
        <ProjectTag project={item.project} />
        <DeviceTag owner={item.owner} online={item.online} />
      </span>
      {busy ? (
        <LoaderIcon size={13} className="animate-spin" aria-hidden />
      ) : (
        <time dateTime={new Date(item.at).toISOString()}>{labels.time(item.at)}</time>
      )}
    </button>
  )
}

/** Finished work, newest first, found by words, month, project, or device. */
export function HistoryDrawer({
  items,
  today,
  labels,
  filter,
  owners,
  search,
  onFilter,
  onClose
}: {
  items: HistoryItem[]
  today: number
  labels: Labels
  filter: HistoryFilter
  /** The devices shown, for choosing one when there are several. */
  owners: (string | null)[]
  search: RefObject<HTMLInputElement | null>
  onFilter(filter: HistoryFilter): void
  onClose(): void
}) {
  const { t } = useTranslation()
  const { opening, open } = useOpening()
  const nameOf = useDeviceNames()
  const list = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, height: 0 })
  // Typing stays ahead of a list of thousands.
  const settled = useDeferredValue(filter)
  const words = useMemo(() => searchWords(settled.query), [settled.query])
  const found = useMemo(() => filterHistory(items, settled, nameOf), [items, settled, nameOf])
  const { rows, height } = useMemo(() => historyRows(found), [found])
  const months = useMemo(() => countMonths(items), [items])
  const projects = useMemo(() => countProjects(items), [items])
  const change = (part: Partial<HistoryFilter>) => onFilter({ ...filter, ...part })
  const filtered = found.length !== items.length || filter.query !== ''

  useEffect(() => {
    const before = document.activeElement
    search.current?.focus({ preventScroll: true })
    return () => {
      // Only takes focus back when closing would drop it.
      const now = document.activeElement
      if (before instanceof HTMLElement && before.isConnected && (!now || now === document.body))
        before.focus({ preventScroll: true })
    }
  }, [search])
  useLayoutEffect(() => {
    const element = list.current
    if (!element) return
    const measure = () => setView({ top: element.scrollTop, height: element.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: another question starts at its newest answer.
  useLayoutEffect(() => {
    list.current?.scrollTo({ top: 0 })
  }, [settled])

  /** Arrows walk from the search field through the rows. */
  const walk = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    if (event.target instanceof HTMLSelectElement || event.nativeEvent.isComposing) return
    const buttons = [...(list.current?.querySelectorAll<HTMLElement>('.overview-row') ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLElement)
    event.preventDefault()
    if (event.key === 'ArrowUp' && at <= 0) return search.current?.focus()
    buttons[at + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
  }

  return (
    <div
      className="overview-drawer"
      role="dialog"
      aria-label={t('overview.history')}
      onKeyDown={walk}
    >
      <header>
        <label className="overview-search">
          <SearchIcon size={15} aria-hidden />
          <input
            ref={search}
            type="search"
            value={filter.query}
            placeholder={t('overview.search')}
            aria-label={t('overview.search')}
            onChange={(event) => change({ query: event.target.value })}
          />
        </label>
        <div className="overview-filters">
          <Select
            aria-label={t('overview.filterMonth')}
            value={filter.month ?? ALL}
            onChange={(event) =>
              change({
                month: event.target.value === ALL ? null : event.target.value,
                range: null
              })
            }
          >
            <option value={ALL}>{t('overview.allMonths')}</option>
            {months.map(({ month }) => (
              <option key={month} value={month}>
                {labels.month(month)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t('overview.filterProject')}
            value={filter.project ?? ALL}
            onChange={(event) =>
              change({ project: event.target.value === ALL ? null : event.target.value })
            }
          >
            <option value={ALL}>{t('overview.allProjects')}</option>
            {projects.map(({ project }) => (
              <option key={project.key} value={project.key}>
                {project.name}
              </option>
            ))}
          </Select>
          {owners.length > 1 ? (
            <Select
              aria-label={t('overview.filterDevice')}
              value={filter.device === undefined ? ALL : (filter.device ?? THIS_MAC)}
              onChange={({ target: { value } }) =>
                change({ device: value === ALL ? undefined : value === THIS_MAC ? null : value })
              }
            >
              <option value={ALL}>{t('overview.allDevices')}</option>
              {owners.map((owner) => (
                <option key={owner ?? THIS_MAC} value={owner ?? THIS_MAC}>
                  {nameOf(owner)}
                </option>
              ))}
            </Select>
          ) : null}
        </div>
        <IconButton
          size="sm"
          className="overview-drawer-close"
          label={t('overview.closeHistory')}
          icon={<XIcon size={15} />}
          onClick={onClose}
        />
      </header>
      <div className="overview-drawer-note">
        <span role="status">
          {t('overview.tasks', { count: found.length, total: labels.number(found.length) })}
        </span>
        {filter.range ? (
          <button
            type="button"
            aria-label={`${labels.range(filter.range, today)}. ${t('overview.clearRange')}`}
            onClick={() => change({ range: null })}
          >
            {labels.range(filter.range, today)}
            <XIcon size={11} aria-hidden />
          </button>
        ) : null}
      </div>
      <div
        className="overview-rows"
        ref={list}
        onScroll={({ currentTarget }) =>
          setView({ top: currentTarget.scrollTop, height: currentTarget.clientHeight })
        }
      >
        {rows.length ? (
          <div style={{ height }}>
            {visibleRows(rows, view.top, view.height).map((row) =>
              row.kind === 'day' ? (
                <h3
                  key={`day ${row.day}`}
                  className="overview-day"
                  style={{ top: row.top, height: DAY_HEIGHT }}
                >
                  {labels.day(row.day, today)}
                  <span>{labels.number(row.count)}</span>
                </h3>
              ) : (
                <HistoryRowButton
                  key={row.item.worker.id}
                  item={row.item}
                  words={words}
                  labels={labels}
                  top={row.top}
                  busy={opening === row.item.worker.id}
                  onOpen={() => {
                    const { worker, owner } = row.item
                    open(worker.id, () =>
                      openWorker({ workerId: worker.id, routerId: worker.routerId }, owner)
                    )
                  }}
                />
              )
            )}
          </div>
        ) : (
          <div className="overview-no-rows">
            <p>{t(items.length ? 'overview.noMatch' : 'overview.noHistory')}</p>
            {filtered ? (
              <Button size="sm" variant="outline" onClick={() => onFilter(EMPTY_FILTER)}>
                {t('overview.clearFilters')}
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
}
