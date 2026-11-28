import { cn } from '@renderer/lib/utils'
import { type ReactNode, useId } from 'react'

export type SegmentedOption<T extends string> = { value: T; label: ReactNode; icon?: ReactNode }

/**
 * A small set of mutually exclusive views, such as Preview and Source: native radio inputs
 * styled as one control, so arrow keys move the choice and only the chosen option is in the
 * tab order. The styles live in `.owlto-segmented` in `assets/main.css`.
 */
export function SegmentedControl<T extends string>({
  value,
  options,
  onValueChange,
  label,
  className
}: {
  value: T
  options: readonly SegmentedOption<T>[]
  onValueChange: (value: T) => void
  /** The group's accessible name. */
  label: string
  className?: string
}) {
  const name = useId()
  return (
    <div role="radiogroup" aria-label={label} className={cn('owlto-segmented', className)}>
      {options.map((option) => {
        const checked = option.value === value
        return (
          <label key={option.value} data-checked={checked || undefined}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={checked}
              onChange={() => onValueChange(option.value)}
            />
            {option.icon}
            <span>{option.label}</span>
          </label>
        )
      })}
    </div>
  )
}
