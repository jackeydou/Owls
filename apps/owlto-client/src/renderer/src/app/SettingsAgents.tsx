import { type AgentProvider, effectiveTiers, providerSchema } from '@owlto/sdk/shared/agents'
import { Button } from '@renderer/components/ui/button'
import { IconButton } from '@renderer/components/ui/icon-button'
import { ChevronDownIcon, ChevronRightIcon } from '@renderer/components/ui/icons'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import routerOwl from '../../../../resources/hand-drawn/router.webp'
import { AgentIcon } from '../router/AgentIcon'
import { RouterInstructionsDialog, useInstructionsPreview } from '../router/RouterInstructions'
import { BuiltinEngineRows } from '../router/RouterSettings'
import { ThreadTitleSection } from '../router/ThreadTitleSettings'
import { AGENT_ACCOUNT_PANES, AgentConnectButton, useAgentSummary } from './AgentAccounts'
import { AgentPermissionSelect, AgentToolRows } from './AgentDefaults'
import { TierList, TiersHeading } from './AgentTiers'
import { useDetectAgents } from './agent-detection'
import { agentConnection, isAgentReady, useAppStore } from './store'

/** The agents that are connected and signed in, in no particular order. */
export function useReadyAgents(): AgentProvider[] {
  return useAppStore(
    useShallow((s) => providerSchema.options.filter((p) => isAgentReady(agentConnection(s, p))))
  )
}

/** An agent's name and account line. */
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
 * Every coding agent, connected or not: its account and the most access its workers get.
 * A row opens to the account, location, and tools.
 */
export function CodingAgents({ guide = false }: { guide?: boolean }) {
  const { t } = useTranslation()
  const ready = useReadyAgents()
  const expanded = useAppStore((s) => s.settingsAgent)
  const [open, setOpen] = useState<AgentProvider | null>(guide ? null : expanded)
  return (
    <>
      {guide ? null : (
        <>
          <h3 className="owlto-settings-heading">{t('agentsPage.coding')}</h3>
          <div className="owlto-agent-list-header owlto-agent-columns connections">
            <span />
            <span>{t('permission')}</span>
            <span />
          </div>
        </>
      )}
      <ul className="owlto-agent-list" aria-label={t('agentsPage.coding')}>
        {providerSchema.options.map((provider) => (
          <li key={provider}>
            <div className="owlto-agent-columns connections">
              <AgentName provider={provider} />
              {ready.includes(provider) ? (
                guide ? (
                  <span className="text-[var(--owl-run)]">{t('guide.connected')}</span>
                ) : (
                  <AgentPermissionSelect provider={provider} />
                )
              ) : (
                <span className="owlto-agent-connect">
                  <AgentConnectButton provider={provider} />
                </span>
              )}
              <span className="owlto-agent-actions">
                <DetailsToggle
                  provider={provider}
                  open={open === provider}
                  onToggle={() => setOpen(open === provider ? null : provider)}
                />
              </span>
            </div>
            {open === provider ? (
              <AgentDetails provider={provider} tools={ready.includes(provider)} />
            ) : null}
          </li>
        ))}
      </ul>
    </>
  )
}

/** The app's model tiers, which the Workspace and projects without their own use. */
export function ModelTiers() {
  const saved = useAppStore((s) => s.settings.agentTiers)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const ready = useReadyAgents()
  // Shown at once, so a dragged row stays where it was dropped while the save runs.
  const [tiers, setTiers] = useState(saved)
  useEffect(() => setTiers(saved), [saved])
  return (
    <>
      <TiersHeading />
      <TierList
        tiers={effectiveTiers(tiers)}
        ready={ready}
        onChange={(agentTiers) => {
          setTiers(agentTiers)
          const settings = useAppStore.getState().settings
          void saveSettings({ ...settings, agentTiers }).then((ok) => {
            if (!ok) setTiers(useAppStore.getState().settings.agentTiers)
          })
        }}
      />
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
      <ModelTiers />
      <RouterCard />
      <ThreadTitleSection />
    </section>
  )
}
