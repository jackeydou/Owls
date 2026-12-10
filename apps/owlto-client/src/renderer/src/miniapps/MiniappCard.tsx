import { ActionButton } from '@renderer/components/ui/action-button'
import { IconButton } from '@renderer/components/ui/icon-button'
import { PencilIcon, SparklesIcon } from '@renderer/components/ui/icons'
import { useTranslation } from 'react-i18next'
import { type MiniappListing, useMiniappListing, useMiniappOpen } from './use-miniapps'
import './miniapps.css'

type Props = {
  /** The app's id, or null when the directive names none Owlto can use. */
  appId: string | null
  /** The name to show until the app is found, or when it is not. */
  title?: string
  /** False draws the card without its button, as on a board tile that opens the note. */
  interactive: boolean
  /** Shows the directive's Markdown for editing, in the note editor. */
  onEditSource?: () => void
}

/**
 * A mini app named in a note (`::app{id=…}`) or a message: a fixed card with the app's name
 * and a button that opens its window or panel. It never runs the app itself.
 */
export function MiniappCard({ appId, title, interactive, onEditSource }: Props) {
  const { t } = useTranslation()
  const listing = useMiniappListing()
  const app =
    appId && listing.kind === 'ready' ? listing.apps.find((one) => one.id === appId) : undefined
  const name = app?.name || title || appId || t('miniapps.card.label')
  const status = cardStatus(listing, appId, Boolean(app))
  return (
    <div className="miniapp-card" data-status={status.kind}>
      <span className="miniapps-icon" aria-hidden>
        <SparklesIcon size={16} />
      </span>
      <span className="miniapp-card-text">
        <strong>{name}</strong>
        <small
          className="miniapp-card-subtitle"
          role={status.kind === 'ok' || status.kind === 'loading' ? undefined : 'note'}
        >
          {status.kind === 'missing'
            ? t('miniapps.card.missing', { id: appId })
            : status.kind === 'off'
              ? t('miniapps.card.off')
              : status.kind === 'badId'
                ? t('miniapps.card.badId')
                : status.kind === 'error'
                  ? status.message
                  : t('miniapps.card.label')}
        </small>
      </span>
      {interactive && app ? <OpenButton appId={app.id} name={app.name} /> : null}
      {onEditSource ? (
        <IconButton
          size="sm"
          label={t('cards.directive.editSource')}
          tooltip={t('cards.directive.editSource')}
          icon={<PencilIcon size={14} />}
          onClick={onEditSource}
        />
      ) : null}
    </div>
  )
}

type CardStatus =
  | { kind: 'ok' | 'loading' | 'missing' | 'off' | 'badId' }
  | { kind: 'error'; message: string }

function cardStatus(listing: MiniappListing, appId: string | null, found: boolean): CardStatus {
  if (!appId) return { kind: 'badId' }
  if (listing.kind === 'ready') return { kind: found ? 'ok' : 'missing' }
  if (listing.kind === 'error') return { kind: 'error', message: listing.message }
  return { kind: listing.kind }
}

function OpenButton({ appId, name }: { appId: string; name: string }) {
  const { t } = useTranslation()
  const { failure, open } = useMiniappOpen(appId, t('miniapps.openFailed', { name }))
  return (
    <>
      <ActionButton
        variant="outline"
        size="sm"
        className="miniapp-card-open"
        aria-label={t('miniapps.card.openLabel', { name })}
        onAction={open}
      >
        {t('miniapps.card.open')}
      </ActionButton>
      {failure ? (
        <pre className="miniapp-card-failure" role="alert">
          {failure}
        </pre>
      ) : null}
    </>
  )
}
