import type { ReactNode } from 'react'

/** A titled card of rows, the one layout every section of the app settings dialog uses. */
export function SettingsGroup({
  title,
  aside,
  children
}: {
  title: ReactNode
  /** Shown at the title's end, such as a count. */
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="miniapp-settings-group">
      <header>
        <h3>{title}</h3>
        {aside ? <span>{aside}</span> : null}
      </header>
      <div className="miniapp-settings-rows">{children}</div>
    </section>
  )
}

/** One row: the name on the left, its control on the right. */
export function SettingsLine({
  label,
  htmlFor,
  tone,
  children
}: {
  label: ReactNode
  htmlFor?: string
  /** `problem` draws the name in the destructive color, for what needs fixing first; `muted`
   * is for a row that only says there is nothing to show. */
  tone?: 'problem' | 'muted'
  children?: ReactNode
}) {
  return (
    <div className="miniapp-settings-row" data-tone={tone}>
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
      {children}
    </div>
  )
}
