import { Button } from '@renderer/components/ui/button'
import { IconButton } from '@renderer/components/ui/icon-button'
import { PlusIcon, XIcon } from '@renderer/components/ui/icons'
import { Ladder, LadderShelf } from '@renderer/components/ui/ladder'
import { RankedMultiSelect } from '@renderer/components/ui/ranked-multi-select'
import { Switch } from '@renderer/components/ui/switch'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  type AgentPick,
  type AgentProvider,
  fullOrder,
  PROJECT_MODEL_LIMIT,
  type ProjectAgents,
  reorderVisible,
  setAgentOn
} from '../../../shared/agents'
import type { Project } from '../../../shared/app'
import { EffortSelect, hasEffort, modelName, pickableModels, useAgentModels } from './AgentDefaults'
import { useRankedCopy } from './ranked-copy'
import { SettingRow } from './SettingRow'
import { AgentName, useReadyAgents } from './SettingsAgents'
import { useAppStore } from './store'

/**
 * One agent's model and effort for this project. A null value follows the Agents setting,
 * which the empty choice names.
 */
function PickCells({
  provider,
  pick,
  disabled,
  onChange
}: {
  provider: AgentProvider
  pick: AgentPick
  disabled: boolean
  onChange(pick: AgentPick): void
}) {
  const { t } = useTranslation()
  const config = useAppStore((s) => s.settings.agents[provider])
  const models = useAgentModels(provider)
  const agent = t(`agent.${provider}`)
  // "Default · Opus", or just "Default" when the Agents page leaves it to the agent too.
  const follow = (value: string | null) =>
    value ? t('projectAgents.followDefault', { value }) : t('projectAgents.followAgent')
  const defaultModel = config.model ? modelName(models, config.model) : null
  const defaultEffort = config.effort
    ? t(`effort.${config.effort}`, { defaultValue: config.effort })
    : null
  return (
    <>
      <RankedMultiSelect
        className="owlto-agent-select"
        value={pick.models}
        options={pickableModels(provider, models).map((m) => ({ value: m.id, label: m.name }))}
        emptyLabel={follow(defaultModel)}
        label={t('agentsPage.modelOf', { agent })}
        max={PROJECT_MODEL_LIMIT}
        disabled={disabled}
        onChange={(next) => onChange({ ...pick, models: next })}
      />
      {hasEffort(provider) ? (
        <EffortSelect
          provider={provider}
          model={pick.models[0] ?? config.model}
          value={pick.effort}
          nullLabel={follow(defaultEffort)}
          label={t('agentsPage.effortOf', { agent })}
          disabled={disabled}
          onChange={(effort) => onChange({ ...pick, effort })}
        />
      ) : (
        <span className="owlto-agent-cell-none" aria-hidden="true" />
      )}
    </>
  )
}

/**
 * Which coding agents a project's tasks use. Off, the project follows the Agents page and
 * shows that order, dimmed; on, it keeps its own order and each agent's models and effort.
 */
export function ProjectAgentsPage({ project }: { project: Project }) {
  const { t } = useTranslation()
  const copy = useRankedCopy()
  const saveProject = useAppStore((s) => s.saveProject)
  const showAgentSettings = useAppStore((s) => s.showAgentSettings)
  const defaults = useAppStore((s) => s.settings.agentOrder)
  const ready = useReadyAgents()
  // Shown at once, so a dragged card stays where it was dropped while the save runs.
  const [agents, setAgents] = useState(project.settings.agents)
  useEffect(() => setAgents(project.settings.agents), [project.settings.agents])
  function save(next: ProjectAgents) {
    setAgents(next)
    void saveProject({
      id: project.id,
      name: project.name,
      settings: { ...project.settings, agents: next }
    })
  }
  const custom = agents.custom
  const order = custom ? agents.order : defaults
  const full = fullOrder(order)
  const ladder = full.filter((a) => a.on && ready.includes(a.id)).map((a) => a.id)
  const shelf = full.filter((a) => !ladder.includes(a.id)).map((a) => a.id)
  const setOrder = (next: typeof order) => save({ ...agents, order: next })
  return (
    <section className="owlto-settings-section owlto-agents-page">
      <h2>{t('projectSettings.page.agents')}</h2>
      <SettingRow label={t('projectAgents.custom')} htmlFor="project-agents-custom">
        <Switch
          id="project-agents-custom"
          checked={custom}
          // Turning it on starts from the order the project follows now.
          onCheckedChange={(on) =>
            save(
              on
                ? { ...agents, custom: true, order: fullOrder(defaults) }
                : { ...agents, custom: false }
            )
          }
        />
      </SettingRow>
      <Ladder
        label={t('agentsPage.order')}
        copy={copy}
        disabled={!custom}
        header={
          <div className="owlto-agent-columns project">
            <span />
            <span>{t('model')}</span>
            <span>{t('effort')}</span>
            <span />
          </div>
        }
        items={ladder.map((provider) => ({
          id: provider,
          label: t(`agent.${provider}`),
          content: (
            <div className="owlto-agent-columns project">
              <AgentName provider={provider} />
              <PickCells
                provider={provider}
                pick={custom ? agents.picks[provider] : { models: [], effort: null }}
                disabled={!custom}
                onChange={(pick) =>
                  save({ ...agents, picks: { ...agents.picks, [provider]: pick } })
                }
              />
              <span className="owlto-agent-actions">
                {custom ? (
                  <IconButton
                    size="icon"
                    icon={<XIcon size={15} />}
                    label={t('agentsPage.remove', { agent: t(`agent.${provider}`) })}
                    tooltip={t('agentsPage.remove', { agent: t(`agent.${provider}`) })}
                    disabled={ladder.length === 1}
                    onClick={() => setOrder(setAgentOn(order, provider, false))}
                  />
                ) : null}
              </span>
            </div>
          )
        }))}
        onReorder={(ids) => setOrder(reorderVisible(order, ids as AgentProvider[]))}
      />
      {custom && shelf.length ? (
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
                      onClick={() => setOrder(setAgentOn(order, provider, true))}
                    />
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => showAgentSettings(provider)}>
                      {t('agentConnect')}
                    </Button>
                  )}
                </span>
              </div>
            </li>
          ))}
        </LadderShelf>
      ) : null}
      {custom ? null : (
        <Button
          size="custom"
          variant="link"
          className="owlto-inline-link owlto-agents-open"
          onClick={() => useAppStore.getState().showSettings('agents')}
        >
          {t('projectAgents.openAgents')}
        </Button>
      )}
    </section>
  )
}
