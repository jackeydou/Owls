import type { AgentProvider } from '@owlto/sdk/shared/app'
import { ActionButton } from '@renderer/components/ui/action-button'
import { ArrowUpIcon, CheckIcon } from '@renderer/components/ui/icons'
import { AnchoredPopover } from '@renderer/components/ui/popover'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { failureMessage } from '../app/failures'
import { OwlAvatar } from '../app/OwlAvatar'
import { agentConnection, useAppStore } from '../app/store'
import { useAgentUpdates, useAgentUpdatesStore, watchAgentUpdates } from './store'
import './agent-updates.css'

/** An agent updated while the panel is open: done, with the version it reports now. */
function UpdatedRow({ provider }: { provider: AgentProvider }) {
  const { t } = useTranslation()
  const version = useAppStore((s) => agentConnection(s, provider).version)
  return (
    <li className="owlto-agent-update" data-done>
      <OwlAvatar speaker={provider} />
      <div>
        <h3>{t(`agent.${provider}`)}</h3>
        <p>{version ? t('agentUpdates.updatedTo', { version }) : t('agentUpdates.updated')}</p>
      </div>
      <CheckIcon size={16} aria-hidden />
    </li>
  )
}

/** The reminder's popover: each agent with a newer release and its Update button. */
function AgentUpdatesPanel() {
  const { t } = useTranslation()
  const updates = useAgentUpdates()
  const { failures, updated, update } = useAgentUpdatesStore()
  const pending = updates.filter((item) => !updated.includes(item.provider))
  return (
    <div className="owlto-agent-updates">
      <header>
        <h2>{t('agentUpdates.title')}</h2>
      </header>
      <ul>
        {pending.map(({ provider, current, latest }) => {
          const failure = failures[provider]
          return (
            <li key={provider} className="owlto-agent-update">
              <OwlAvatar speaker={provider} />
              <div>
                <h3>{t(`agent.${provider}`)}</h3>
                <p>{t('agentUpdates.versions', { current, latest })}</p>
              </div>
              <ActionButton
                variant="outline"
                size="sm"
                onAction={() => update(provider)}
                doneLabel={t('agentUpdates.updated')}
              >
                {t('agentUpdates.update')}
              </ActionButton>
              {failure ? (
                <p className="owlto-agent-update-error" role="alert">
                  {failureMessage(failure)}
                  {failure.code === 'agent_update_failed' && failure.message ? (
                    <code>{failure.message}</code>
                  ) : null}
                </p>
              ) : null}
            </li>
          )
        })}
        {updated.map((provider) => (
          <UpdatedRow key={provider} provider={provider} />
        ))}
      </ul>
    </div>
  )
}

/**
 * A row at the foot of the left sidebar, shown while a connected agent CLI has
 * a newer release. A click opens the list with an Update button per agent.
 */
export function AgentUpdateEntry() {
  const { t } = useTranslation()
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const updates = useAgentUpdates()
  useEffect(() => watchAgentUpdates(), [])
  // The row stays while its panel is open, so the last update can show it finished.
  if (updates.length === 0 && !open) return null
  const label =
    updates.length === 1
      ? t('agentUpdates.one', { agent: t(`agent.${updates[0].provider}`) })
      : t('agentUpdates.many', { count: updates.length })
  const close = () => {
    setOpen(false)
    useAgentUpdatesStore.getState().settle()
  }
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className="router-sidebar-item router-sidebar-action router-sidebar-agent-update"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-current={open || undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <ArrowUpIcon size={17} />
        <span>{updates.length ? label : t('agentUpdates.title')}</span>
        {updates.length ? <i className="update" aria-hidden /> : null}
      </button>
      <AnchoredPopover
        anchor={anchor}
        open={open}
        onClose={close}
        label={t('agentUpdates.title')}
        placement="top-start"
      >
        <AgentUpdatesPanel />
      </AnchoredPopover>
    </>
  )
}
