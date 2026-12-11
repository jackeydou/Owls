import { Button } from '@renderer/components/ui/button'
import { IconButton } from '@renderer/components/ui/icon-button'
import { ChevronDownIcon, ChevronRightIcon, PlusIcon, XIcon } from '@renderer/components/ui/icons'
import { Ladder, LadderShelf } from '@renderer/components/ui/ladder'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import routerOwl from '../../../../resources/owl-avatars/router.svg'
import {
  type AgentProvider,
  fullOrder,
  providerSchema,
  reorderVisible,
  setAgentOn
} from '../../../shared/agents'
import { AgentIcon } from '../router/AgentIcon'
import { RouterInstructionsDialog, useInstructionsPreview } from '../router/RouterInstructions'
import { BuiltinEngineRows } from '../router/RouterSettings'
import { AGENT_ACCOUNT_PANES, AgentConnectButton, useAgentSummary } from './AgentAccounts'
import { AgentDefaultCells, AgentToolRows } from './AgentDefaults'
import { useDetectAgents } from './agent-detection'
import { useRankedCopy } from './ranked-copy'
import { agentConnection, isAgentReady, useAppStore } from './store'

/** The agents that are connected and signed in, in no particular order. */
export function useReadyAgents(): AgentProvider[] {
  return useAppStore(
    useShallow((s) => providerSchema.options.filter((p) => isAgentReady(agentConnection(s, p))))
  )
}

/** An agent's name and account line, shared by ladder cards and shelf rows. */
export function AgentName({ provider }: { provider: AgentProvider }) {
  const { t } = useTranslation()
  const summary = useAgentSummary(provider)
  return (
    <span className="owlto-agent-name">
      <AgentIcon provider={provider} />
      <span>
        <strong>{t(`agent.${provider}`)}</strong>
        <small data-missing={summary.missing || undefined}>{summary.line}</small>
      </span>
    </span>
  )
}

/** Opens or closes an agent's details: its account, location, and tools. */
function DetailsToggle({
  provider,
  open,
  onToggle
}: {
  provider: AgentProvider
  open: boolean
  onToggle(): void
}) {
  const { t } = useTranslation()
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon
  return (
    <IconButton
      size="icon"
      className="owlto-agent-toggle"
      icon={<Chevron size={16} />}
      label={t('agentsPage.details', { agent: t(`agent.${provider}`) })}
      aria-expanded={open}
      onClick={onToggle}
    />
  )
}

function AgentDetails({ provider, tools }: { provider: AgentProvider; tools: boolean }) {
  const Account = AGENT_ACCOUNT_PANES[provider]
  return (
    <div className="owlto-agent-details">
      <Account />
      {tools ? <AgentToolRows provider={provider} /> : null}
    </div>
  )
}

/**
 * The coding agents that take tasks, numbered in the order they take them, and under them
 * the ones set aside or not connected. Each card holds the agent's settings for new workers.
 */
function CodingAgents() {
  const { t } = useTranslation()
  const copy = useRankedCopy()
  const order = useAppStore((s) => s.settings.agentOrder)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const ready = useReadyAgents()
  const expanded = useAppStore((s) => s.settingsAgent)
  const [open, setOpen] = useState<AgentProvider | null>(expanded)
  const full = fullOrder(order)
  const ladder = full.filter((a) => a.on && ready.includes(a.id)).map((a) => a.id)
  const shelf = full.filter((a) => !ladder.includes(a.id)).map((a) => a.id)
  function save(agentOrder: typeof order) {
    const settings = useAppStore.getState().settings
    void saveSettings({ ...settings, agentOrder })
  }
  const toggle = (provider: AgentProvider) => setOpen(open === provider ? null : provider)
  return (
    <>
      <h3 className="owlto-settings-heading">{t('agentsPage.coding')}</h3>
      <Ladder
        label={t('agentsPage.order')}
        copy={copy}
        header={
          <div className="owlto-agent-columns">
            <span />
            <span>{t('model')}</span>
            <span>{t('effort')}</span>
            <span>{t('permission')}</span>
            <span />
          </div>
        }
        items={ladder.map((provider) => ({
          id: provider,
          label: t(`agent.${provider}`),
          content: (
            <>
              <div className="owlto-agent-columns">
                <AgentName provider={provider} />
                <AgentDefaultCells provider={provider} />
                <span className="owlto-agent-actions">
                  <IconButton
                    size="icon"
                    icon={<XIcon size={15} />}
                    label={t('agentsPage.remove', { agent: t(`agent.${provider}`) })}
                    tooltip={t('agentsPage.remove', { agent: t(`agent.${provider}`) })}
                    disabled={ladder.length === 1}
                    onClick={() => save(setAgentOn(order, provider, false))}
                  />
                  <DetailsToggle
                    provider={provider}
                    open={open === provider}
                    onToggle={() => toggle(provider)}
                  />
                </span>
              </div>
              {open === provider ? <AgentDetails provider={provider} tools /> : null}
            </>
          )
        }))}
        onReorder={(ids) => save(reorderVisible(order, ids as AgentProvider[]))}
      />
      {shelf.length ? (
        <LadderShelf label={t('agentsPage.unused')}>
          {shelf.map((provider) => (
            <li key={provider} className="owlto-ladder-shelf-row">
              <div className="owlto-agent-shelf-head">
                <AgentName provider={provider} />
                <span className="owlto-agent-actions">
                  {ready.includes(provider) ? (
                    <IconButton
                      size="icon"
                      variant="outline"
                      icon={<PlusIcon size={15} />}
                      label={t('agentsPage.add', { agent: t(`agent.${provider}`) })}
                      tooltip={t('agentsPage.add', { agent: t(`agent.${provider}`) })}
                      onClick={() => save(setAgentOn(order, provider, true))}
                    />
                  ) : (
                    <AgentConnectButton provider={provider} />
                  )}
                  <DetailsToggle
                    provider={provider}
                    open={open === provider}
                    onToggle={() => toggle(provider)}
                  />
                </span>
              </div>
              {open === provider ? (
                <AgentDetails provider={provider} tools={ready.includes(provider)} />
              ) : null}
            </li>
          ))}
        </LadderShelf>
      ) : null}
    </>
  )
}

/** The Router: its instructions, opened in a dialog from one card. */
function RouterCard() {
  const { t } = useTranslation()
  const preview = useInstructionsPreview()
  const [editing, setEditing] = useState(false)
  return (
    <>
      <h3 className="owlto-settings-heading">{t('agentsPage.router')}</h3>
      <div className="owlto-router-card">
        <img src={routerOwl} alt="" className="owlto-router-card-owl" />
        <p className="owlto-router-card-preview">{preview.text}</p>
        <Button size="sm" variant="outline" aria-haspopup="dialog" onClick={() => setEditing(true)}>
          {t('agentsPage.editInstructions')}
        </Button>
      </div>
      <BuiltinEngineRows />
      {editing ? <RouterInstructionsDialog onClose={() => setEditing(false)} /> : null}
    </>
  )
}

/** Every coding agent and the Router on one page. */
export function AgentsSettingsPane() {
  const { t } = useTranslation()
  useDetectAgents()
  return (
    <section className="owlto-settings-section owlto-agents-page">
      <h2>{t('agents.title')}</h2>
      <CodingAgents />
      <RouterCard />
    </section>
  )
}
