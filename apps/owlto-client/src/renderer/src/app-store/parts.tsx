import type { Failure } from '@owlto/sdk/shared/app'
import type { AscBuildBeta, AscVersionState } from '@owlto/sdk/shared/app-store'
import {
  AlertCircleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  LoaderIcon
} from '@renderer/components/ui/icons'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { failureMessage } from '../app/failures'

export type Tone = 'good' | 'warn' | 'bad' | 'muted' | 'busy'

export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className="asc-status" data-tone={tone}>
      {tone === 'busy' ? <LoaderIcon size={12} className="animate-spin" /> : <i aria-hidden />}
      {children}
    </span>
  )
}

export const betaTone = (state: AscBuildBeta): Tone =>
  state === 'ready' || state === 'beta_approved'
    ? 'good'
    : state === 'in_beta_review' || state === 'missing_compliance'
      ? 'warn'
      : state === 'beta_rejected'
        ? 'bad'
        : state === 'processing'
          ? 'busy'
          : 'muted'

export const versionTone = (state: AscVersionState): Tone =>
  state === 'live'
    ? 'good'
    : state === 'waiting_for_review' ||
        state === 'in_review' ||
        state === 'pending_release' ||
        state === 'awaiting_release'
      ? 'warn'
      : state === 'rejected'
        ? 'bad'
        : 'muted'

export function ErrorLine({ failure }: { failure: Failure }) {
  return (
    <p className="asc-error" role="alert">
      <AlertCircleIcon size={15} />
      {failureMessage(failure)}
      {failure.code === 'asc_request_failed' && failure.message ? ` (${failure.message})` : ''}
    </p>
  )
}

/** A section the user can fold; folding is per session, since the panel is a glance. */
export function Section({
  title,
  meta,
  action,
  children
}: {
  title: string
  meta?: string
  action?: ReactNode
  children: ReactNode
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(true)
  return (
    <section className="asc-section">
      <header>
        <button
          type="button"
          aria-expanded={open}
          aria-label={t(open ? 'appStore.collapse' : 'appStore.expand', { section: title })}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
          <h3>{title}</h3>
          {meta ? <span>{meta}</span> : null}
        </button>
        {action}
      </header>
      {open ? <div className="asc-section-body">{children}</div> : null}
    </section>
  )
}
