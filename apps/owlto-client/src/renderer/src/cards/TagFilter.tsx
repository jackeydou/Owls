import { Button } from '@renderer/components/ui/button'
import { ChevronDownIcon, PencilIcon, TagIcon, TrashIcon } from '@renderer/components/ui/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger
} from '@renderer/components/ui/menu'
import { AnchoredPopover } from '@renderer/components/ui/popover'
import {
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'
import { useCardsStore } from './store'
import { cleanTag, fitCount, rowTags, type TagCount, tagCounts } from './tags'

/** Gap between chips, as `.cards-tags-row` sets it. */
const GAP = 6
/** Room kept for the "+N" button at the row's end. */
const MORE_WIDTH = 56

type Point = { x: number; y: number }
type MenuState = { tag: string; point: Point; chip: HTMLElement }

/**
 * The tag filter over the note list: one row of tags, most used first. Tags that do not fit
 * wait behind "+N", which opens every tag in a panel laid over the row and the notes, so the
 * list never moves. Right-click a tag to rename, merge, or remove it on every note.
 */
export function TagFilter() {
  const { t } = useTranslation()
  const cards = useCardsStore((s) => s.cards)
  const picked = useCardsStore((s) => s.filter.tag)
  const setFilter = useCardsStore((s) => s.setFilter)
  const retag = useCardsStore((s) => s.retag)
  const counts = useMemo(() => tagCounts(cards), [cards])
  const names = useMemo(() => counts.map((count) => count.tag), [counts])
  const notesOf = useMemo(() => new Map(counts.map((c) => [c.tag, c.notes])), [counts])

  const row = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const moreButton = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState<string[]>(names)
  const [open, setOpen] = useState(false)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [merging, setMerging] = useState<{ tag: string; chip: HTMLElement } | null>(null)

  // Widths come from a hidden copy of every chip, so a hidden tag is measured at its real size.
  useLayoutEffect(() => {
    const bar = row.current
    const copy = measure.current
    if (!bar || !copy) return
    const fit = () => {
      const chips = [...copy.children] as HTMLElement[]
      const all = chips[0]?.offsetWidth ?? 0
      const width = new Map(names.map((name, index) => [name, chips[index + 1]?.offsetWidth ?? 0]))
      const fits = (order: string[]) =>
        Math.max(
          0,
          fitCount(
            [all, ...order.map((name) => width.get(name) ?? 0)],
            bar.clientWidth,
            GAP,
            MORE_WIDTH
          ) - 1
        )
      setShown(rowTags(names, picked, fits))
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [names, picked])

  const hidden = names.length - shown.length
  // Nothing left to show in the panel: it closes.
  useEffect(() => {
    if (open && hidden === 0) setOpen(false)
  }, [open, hidden])

  // The panel closes on Escape and on a press outside it. A menu, merge card, or rename
  // opened from inside it keeps it open until that finishes.
  const busy = menu !== null || merging !== null || renaming !== null
  useEffect(() => {
    if (!open || busy) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target || panel.current?.contains(target) || moreButton.current?.contains(target)) return
      setOpen(false)
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      moreButton.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open, busy])

  if (!names.length) return null

  const pick = (tag: string | null) => {
    setFilter({ tag: tag === picked ? null : tag })
    setOpen(false)
  }
  const onContextMenu = (tag: string) => (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    const chip = event.currentTarget
    const fromKeyboard = event.button !== 2 && event.clientX === 0 && event.clientY === 0
    const box = chip.getBoundingClientRect()
    setMenu({
      tag,
      chip,
      point: fromKeyboard
        ? { x: box.left + 8, y: box.bottom }
        : { x: event.clientX, y: event.clientY }
    })
  }
  const chip = (tag: string, where: 'row' | 'panel') =>
    renaming === tag && (where === 'panel') === open ? (
      <RenameField
        key={tag}
        tag={tag}
        onDone={async (name) => {
          setRenaming(null)
          if (name && name !== tag) await retag(tag, name)
        }}
      />
    ) : (
      <button
        key={tag}
        type="button"
        aria-pressed={picked === tag}
        aria-haspopup="menu"
        onClick={() => pick(tag)}
        onContextMenu={onContextMenu(tag)}
      >
        #{tag}
        <small>{notesOf.get(tag)}</small>
      </button>
    )
  const allChip = (
    <button type="button" aria-pressed={picked === null} onClick={() => pick(null)}>
      {t('cards.allTags')}
      <small>{cards.length}</small>
    </button>
  )
  const toggle = (
    <button
      ref={moreButton}
      type="button"
      className="cards-tags-more"
      aria-expanded={open}
      aria-label={open ? t('cards.hideTags') : t('cards.showAllTags', { count: names.length })}
      onClick={() => setOpen((value) => !value)}
    >
      +{hidden}
      <ChevronDownIcon size={13} />
    </button>
  )

  return (
    <div className="cards-tags">
      <div ref={row} className="cards-tags-row" role="toolbar" aria-label={t('cards.tags')}>
        {allChip}
        {shown.map((tag) => chip(tag, 'row'))}
        {hidden > 0 ? toggle : null}
      </div>
      <div ref={measure} className="cards-tags-row cards-tags-measure" aria-hidden>
        <button type="button" tabIndex={-1}>
          {t('cards.allTags')}
          <small>{cards.length}</small>
        </button>
        {names.map((tag) => (
          <button key={tag} type="button" tabIndex={-1}>
            #{tag}
            <small>{notesOf.get(tag)}</small>
          </button>
        ))}
      </div>
      {open ? (
        <div
          ref={panel}
          className="cards-tags-panel"
          role="dialog"
          aria-label={t('cards.allTagsPanel')}
        >
          <div className="cards-tags-row" role="toolbar" aria-label={t('cards.tags')}>
            {allChip}
            {names.map((tag) => chip(tag, 'panel'))}
            {toggle}
          </div>
        </div>
      ) : null}
      <TagMenu
        state={menu}
        onClose={() => setMenu(null)}
        onRename={(tag) => setRenaming(tag)}
        onMerge={(tag, chipElement) => setMerging({ tag, chip: chipElement })}
        onRemove={(tag) => void retag(tag, null)}
      />
      <MergeCard
        state={merging}
        counts={counts}
        onClose={() => setMerging(null)}
        onMerge={async (from, to) => {
          const changed = await retag(from, to)
          if (changed !== null) setMerging(null)
        }}
      />
    </div>
  )
}

function TagMenu({
  state,
  onClose,
  onRename,
  onMerge,
  onRemove
}: {
  state: MenuState | null
  onClose: () => void
  onRename: (tag: string) => void
  onMerge: (tag: string, chip: HTMLElement) => void
  onRemove: (tag: string) => void
}) {
  const { t } = useTranslation()
  // A choice that opens a field keeps focus there; the rest hand it back to the chip.
  const keepFocus = useRef(false)
  const last = useRef(state)
  if (state) last.current = state
  const shownState = state ?? last.current
  return (
    <Menu open={state !== null} onOpenChange={(open) => (open ? null : onClose())} modal={false}>
      <MenuTrigger asChild>
        <span
          aria-hidden
          className="card-menu-anchor"
          style={shownState ? { left: shownState.point.x, top: shownState.point.y } : undefined}
        />
      </MenuTrigger>
      <MenuContent
        align="start"
        side="bottom"
        sideOffset={2}
        className="min-w-[180px]"
        aria-label={shownState ? t('cards.tagMenu', { tag: shownState.tag }) : undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (!keepFocus.current) shownState?.chip.focus({ preventScroll: true })
          keepFocus.current = false
        }}
      >
        <MenuItem
          onSelect={() => {
            if (!shownState) return
            keepFocus.current = true
            onRename(shownState.tag)
          }}
        >
          <PencilIcon size={15} />
          {t('cards.renameTag')}
        </MenuItem>
        <MenuItem
          onSelect={() => {
            if (!shownState) return
            keepFocus.current = true
            onMerge(shownState.tag, shownState.chip)
          }}
        >
          <TagIcon size={15} />
          {t('cards.mergeTag')}
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          className="text-destructive [&_svg]:text-destructive"
          onSelect={() => shownState && onRemove(shownState.tag)}
        >
          <TrashIcon size={15} />
          {t('cards.removeTag')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

/** A chip turned into a name field: Enter or leaving it saves, Escape keeps the old name. */
function RenameField({ tag, onDone }: { tag: string; onDone: (name: string | null) => void }) {
  const { t } = useTranslation()
  const field = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  const finish = (name: string | null) => {
    if (done.current) return
    done.current = true
    onDone(name)
  }
  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [])
  return (
    <span className="cards-tags-rename">
      #
      <input
        ref={field}
        defaultValue={tag}
        size={Math.max(4, tag.length + 1)}
        maxLength={32}
        aria-label={t('cards.renameTagLabel', { tag })}
        onKeyDown={(event) => {
          if (event.key === 'Enter') finish(cleanTag(event.currentTarget.value) || null)
          if (event.key === 'Escape') {
            event.stopPropagation()
            finish(null)
          }
        }}
        onBlur={(event) => finish(cleanTag(event.currentTarget.value) || null)}
      />
    </span>
  )
}

/** Picks the tag to merge into: type to narrow, arrows to move, Enter or Merge to run. */
function MergeCard({
  state,
  counts,
  onClose,
  onMerge
}: {
  state: { tag: string; chip: HTMLElement } | null
  counts: TagCount[]
  onClose: () => void
  onMerge: (from: string, to: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [pending, setPending] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new merge starts empty.
  useEffect(() => {
    setQuery('')
    setActive(0)
  }, [state?.tag])
  const from = state?.tag ?? ''
  const notes = counts.find((count) => count.tag === from)?.notes ?? 0
  const needle = cleanTag(query).toLocaleLowerCase()
  const options = counts.filter(
    ({ tag }) => tag !== from && (!needle || tag.toLocaleLowerCase().includes(needle))
  )
  const target = options[Math.min(active, options.length - 1)]
  const run = async () => {
    if (!target || pending) return
    setPending(true)
    try {
      await onMerge(from, target.tag)
    } finally {
      setPending(false)
    }
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((index) => Math.min(Math.max(index + step, 0), Math.max(options.length - 1, 0)))
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      void run()
    }
  }
  return (
    <AnchoredPopover
      anchor={state?.chip ?? null}
      open={state !== null}
      onClose={onClose}
      label={t('cards.mergeTagTitle', { tag: from })}
      className="cards-merge w-[300px] p-1.5"
    >
      <input
        data-autofocus
        className="cards-merge-search"
        value={query}
        placeholder={t('cards.mergeTagSearch')}
        aria-label={t('cards.mergeTagTitle', { tag: from })}
        aria-controls="cards-merge-options"
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
        }}
        onKeyDown={onKeyDown}
      />
      {options.length ? (
        <div id="cards-merge-options" role="listbox" className="cards-merge-options">
          {options.map((option, index) => (
            <div
              key={option.tag}
              role="option"
              tabIndex={-1}
              aria-selected={option === target}
              onPointerMove={() => setActive(index)}
              onClick={() => setActive(index)}
              onDoubleClick={() => void run()}
              onKeyDown={() => undefined}
            >
              <span>#{option.tag}</span>
              <small>{option.notes}</small>
            </div>
          ))}
        </div>
      ) : (
        <p className="cards-merge-empty">{t('cards.mergeNoMatch')}</p>
      )}
      <footer className="cards-merge-footer">
        <span>
          {target ? t('cards.mergeSummary', { from, to: target.tag, count: notes }) : null}
        </span>
        <Button size="sm" pending={pending} disabled={!target} onClick={() => void run()}>
          {t('cards.merge')}
        </Button>
      </footer>
    </AnchoredPopover>
  )
}
