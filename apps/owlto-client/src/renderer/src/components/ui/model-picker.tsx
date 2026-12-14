import { groupByFamily } from '@renderer/lib/model-families'
import { cn } from '@renderer/lib/utils'
import { type ReactNode, useState } from 'react'
import { CheckIcon, SearchIcon } from './icons'
import { AnchoredPopover } from './popover'

export type ModelOption = { id: string; name: string }

export type ModelPickerCopy = {
  search: string
  noMatch: string
  /** Names a chip whose model has no variant words. */
  standard: string
  /** Heads the row that holds the null choice. */
  defaults: string
  more(count: number): string
}

type ChipRow = { key: string; family: string | null; chips: Array<{ id: string; label: string }> }

/**
 * Families with several models get a labeled row of variant chips; runs of one-model
 * families share one unlabeled row of full-name chips, so they do not take a line each.
 */
function chipRows(options: ModelOption[], standard: string): ChipRow[] {
  const rows: ChipRow[] = []
  for (const group of groupByFamily(options, (o) => o.name)) {
    if (group.items.length > 1) {
      rows.push({
        key: group.family,
        family: group.family,
        chips: group.items.map(({ item, variant }) => ({ id: item.id, label: variant || standard }))
      })
      continue
    }
    const item = group.items[0].item
    const last = rows.at(-1)
    if (last && last.family === null) last.chips.push({ id: item.id, label: item.name })
    else
      rows.push({ key: `one:${item.id}`, family: null, chips: [{ id: item.id, label: item.name }] })
  }
  return rows
}

/** Without a search, this many models show; the rest wait for a search. */
const SHOWN = 24

/**
 * Picks one model from a long list. The trigger matches the shared `Select`; the card has
 * a search field and the models as chips grouped by family, the picked one checked. The
 * first row holds the null choice, `nullLabel`.
 */
export function ModelPicker({
  value,
  options,
  nullLabel,
  label,
  copy,
  disabled,
  className,
  onChange
}: {
  value: string | null
  options: ModelOption[]
  nullLabel: string
  label: string
  copy: ModelPickerCopy
  disabled?: boolean
  className?: string
  onChange(model: string | null): void
}): ReactNode {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  // A saved model the agent no longer lists stays visible, so the choice is not lost silently.
  const all =
    value && !options.some((o) => o.id === value)
      ? [...options, { id: value, name: value }]
      : options
  const needle = query.trim().toLowerCase()
  const matches = needle
    ? all.filter((o) => `${o.name} ${o.id}`.toLowerCase().includes(needle))
    : all
  const shown = needle ? matches : matches.filter((o, i) => i < SHOWN || o.id === value)
  const rows = chipRows(shown, copy.standard)
  const current = value ? (all.find((o) => o.id === value)?.name ?? value) : nullLabel
  function pick(model: string | null) {
    onChange(model)
    setOpen(false)
    setQuery('')
  }
  const chip = (id: string | null, text: string) => {
    const on = id === value
    return (
      <button
        key={id ?? ''}
        type="button"
        className={cn('owlto-picker-chip', on && 'on')}
        aria-pressed={on}
        onClick={() => pick(id)}
      >
        {on ? <CheckIcon size={11} aria-hidden /> : null}
        {text}
      </button>
    )
  }
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-state={open ? 'open' : 'closed'}
        disabled={disabled}
        className={cn('owlto-select-button owlto-model-picker', className)}
        onClick={() => setOpen(!open)}
      >
        <span className="owlto-model-picker-text">{current}</span>
      </button>
      <AnchoredPopover
        anchor={anchor}
        open={open}
        label={label}
        className="owlto-model-picker-card"
        onClose={() => {
          setOpen(false)
          setQuery('')
        }}
      >
        <label className="owlto-picker-search">
          <SearchIcon size={14} aria-hidden />
          <input
            type="search"
            data-autofocus
            aria-label={copy.search}
            placeholder={copy.search}
            maxLength={100}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <ul className="owlto-picker-groups">
          {needle ? null : (
            <li className="owlto-picker-group">
              <span className="owlto-picker-family">{copy.defaults}</span>
              <span className="owlto-picker-chips">{chip(null, nullLabel)}</span>
            </li>
          )}
          {rows.map((row) => (
            <li key={row.key} className="owlto-picker-group">
              {row.family ? <span className="owlto-picker-family">{row.family}</span> : null}
              <span className="owlto-picker-chips">
                {row.chips.map((c) => chip(c.id, c.label))}
              </span>
            </li>
          ))}
        </ul>
        {needle && !matches.length ? <p className="owlto-picker-note">{copy.noMatch}</p> : null}
        {!needle && matches.length > shown.length ? (
          <p className="owlto-picker-note">{copy.more(matches.length - shown.length)}</p>
        ) : null}
      </AnchoredPopover>
    </>
  )
}
