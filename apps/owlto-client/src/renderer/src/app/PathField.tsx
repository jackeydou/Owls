import { ActionIconButton } from '@renderer/components/ui/action-button'
import {
  AlertCircleIcon,
  FileIcon,
  FolderIcon,
  FolderPenIcon,
  LoaderIcon,
  RotateCcwIcon
} from '@renderer/components/ui/icons'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useAction } from '@renderer/components/ui/use-action'
import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from './store'

let homeRequest: Promise<string | null> | null = null

/** The user's home folder, read once per window, so paths can be shown as `~/…`. */
function useHomeFolder(): string | null {
  const homeFolder = useAppStore((s) => s.homeFolder)
  const [home, setHome] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    homeRequest ??= homeFolder()
    void homeRequest.then((path) => {
      if (live) setHome(path)
    })
    return () => {
      live = false
    }
  }, [homeFolder])
  return home
}

/** The path with the home folder as `~`, split at its last separator so the middle truncates. */
export function splitPath(
  path: string,
  home: string | null
): { head: string; separator: string; tail: string } {
  const base = home?.replace(/[\\/]+$/, '')
  const underHome =
    base &&
    path.startsWith(base) &&
    (path.length === base.length || /[\\/]/.test(path[base.length]))
  const shown = base && underHome ? `~${path.slice(base.length)}` : path
  const cut = Math.max(shown.lastIndexOf('/'), shown.lastIndexOf('\\'))
  return cut < 0
    ? { head: '', separator: '', tail: shown }
    : { head: shown.slice(0, cut), separator: shown[cut], tail: shown.slice(cut + 1) }
}

/**
 * One line for a folder or file Settings shows: an icon, the path with `~` for home and the
 * middle cut when it is long, and the row's actions at its end. Clicking the path opens it in
 * the file manager when `onReveal` is given; the full path is in its tooltip.
 */
export function PathField({
  path,
  kind = 'folder',
  onReveal,
  revealLabel: openLabel,
  children
}: {
  path: string | null
  kind?: 'folder' | 'file'
  /** Opens the folder in the file manager; the path is plain text without it. */
  onReveal?: () => Promise<unknown>
  /** What clicking the path does, when `onReveal` opens it somewhere other than the file manager. */
  revealLabel?: string
  /** Actions after the path, such as `PathChangeButton` and `PathResetButton`. */
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const home = useHomeFolder()
  const { phase, run } = useAction(onReveal ?? (async () => undefined))
  const Icon = kind === 'file' ? FileIcon : FolderIcon
  const { head, separator, tail } = path
    ? splitPath(path, home)
    : { head: '', separator: '', tail: '' }
  const glyph =
    phase === 'pending' ? (
      <LoaderIcon size={14} className="animate-spin" aria-hidden />
    ) : phase === 'failed' ? (
      <AlertCircleIcon size={14} aria-hidden />
    ) : (
      <Icon size={14} aria-hidden />
    )
  const text = (
    <span className="owlto-path-field-text">
      {glyph}
      {path ? (
        <span className="owlto-path-field-path" translate="no">
          <span className="owlto-path-field-head">{head}</span>
          <span className="owlto-path-field-tail">
            <span className="owlto-path-field-separator">{separator}</span>
            {tail}
          </span>
        </span>
      ) : (
        <span className="owlto-path-field-path owlto-path-field-empty">…</span>
      )}
    </span>
  )
  const revealLabel =
    openLabel ??
    (window.owltoPlatform === 'darwin' ? t('pathField.revealFinder') : t('pathField.reveal'))
  return (
    <div className="owlto-path-field" data-kind={kind}>
      {path ? (
        <Tooltip>
          <TooltipTrigger asChild>
            {onReveal ? (
              <button
                type="button"
                className="owlto-path-field-reveal"
                aria-label={`${revealLabel}: ${path}`}
                aria-busy={phase === 'pending' || undefined}
                onClick={() => void run()}
              >
                {text}
              </button>
            ) : (
              // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users reach the full path in the tooltip.
              <span tabIndex={0}>{text}</span>
            )}
          </TooltipTrigger>
          <TooltipContent side="bottom" className="owlto-path-field-tooltip">
            <span translate="no">{path}</span>
            {onReveal ? <span className="owlto-path-field-tooltip-hint">{revealLabel}</span> : null}
          </TooltipContent>
        </Tooltip>
      ) : (
        text
      )}
      {children ? <div className="owlto-path-field-actions">{children}</div> : null}
    </div>
  )
}

/** Picks another folder or file; the new path shows in the field, so it only needs to spin. */
export function PathChangeButton({
  kind = 'folder',
  disabled,
  onAction
}: {
  kind?: 'folder' | 'file'
  disabled?: boolean
  onAction: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const label = kind === 'file' ? t('pathField.changeFile') : t('pathField.changeFolder')
  return (
    <ActionIconButton
      size="custom"
      className="owlto-path-field-icon"
      icon={<FolderPenIcon size={15} />}
      label={label}
      tooltip={label}
      disabled={disabled}
      onAction={async () => void (await onAction())}
    />
  )
}

/** Goes back to the default; shown only while the user has picked their own. */
export function PathResetButton({ onAction }: { onAction: () => Promise<unknown> }) {
  const { t } = useTranslation()
  return (
    <ActionIconButton
      size="custom"
      className="owlto-path-field-icon"
      icon={<RotateCcwIcon size={14} />}
      label={t('pathField.reset')}
      tooltip={t('pathField.reset')}
      onAction={async () => void (await onAction())}
    />
  )
}
