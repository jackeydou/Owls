import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { cn } from '@renderer/lib/utils'
import type { ReactNode } from 'react'
import { CheckIcon } from './icons'
import { MenuContent } from './menu'

export type RankedOption = { value: string; label: string }

/**
 * A select that picks several options in order. Each pick joins the end and shows its
 * place as a number; picking it again takes it out. The first row clears the picks and
 * reads `emptyLabel`. The trigger matches the shared `Select` and names the first pick,
 * with how many more follow it.
 */
export function RankedMultiSelect({
  value,
  options,
  emptyLabel,
  label,
  max,
  disabled,
  className,
  onChange
}: {
  value: string[]
  options: RankedOption[]
  emptyLabel: string
  label: string
  max?: number
  disabled?: boolean
  className?: string
  onChange(value: string[]): void
}): ReactNode {
  const name = (id: string) => options.find((o) => o.value === id)?.label ?? id
  // Picks the options no longer list stay, so a saved choice is not lost silently.
  const rows = [
    ...options,
    ...value
      .filter((id) => !options.some((o) => o.value === id))
      .map((id) => ({ value: id, label: id }))
  ]
  const full = max !== undefined && value.length >= max
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        disabled={disabled}
        aria-label={label}
        className={cn('owlto-select-button owlto-ranked-select', className)}
      >
        <span className="owlto-ranked-select-text">
          {value.length ? name(value[0]) : emptyLabel}
        </span>
        {value.length > 1 ? (
          <span className="owlto-ranked-select-more">+{value.length - 1}</span>
        ) : null}
      </DropdownMenu.Trigger>
      <MenuContent align="start" className="p-1.5">
        <DropdownMenu.CheckboxItem
          checked={!value.length}
          onSelect={() => onChange([])}
          className="owlto-ranked-option"
        >
          <span className={cn('owlto-ranked-mark', !value.length && 'on')} aria-hidden="true">
            {value.length ? null : <CheckIcon size={12} />}
          </span>
          <span className="owlto-ranked-option-label">{emptyLabel}</span>
        </DropdownMenu.CheckboxItem>
        <DropdownMenu.Separator className="mx-1 my-1 h-px bg-border" />
        {rows.map((option) => {
          const at = value.indexOf(option.value)
          const picked = at >= 0
          return (
            <DropdownMenu.CheckboxItem
              key={option.value}
              checked={picked}
              disabled={!picked && full}
              onSelect={(event) => {
                // Stays open, so several models can be picked in one go.
                event.preventDefault()
                onChange(
                  picked ? value.filter((id) => id !== option.value) : [...value, option.value]
                )
              }}
              className="owlto-ranked-option"
            >
              <span className={cn('owlto-ranked-mark', picked && 'on')} aria-hidden="true">
                {picked ? at + 1 : null}
              </span>
              <span className="owlto-ranked-option-label">{option.label}</span>
            </DropdownMenu.CheckboxItem>
          )
        })}
      </MenuContent>
    </DropdownMenu.Root>
  )
}
