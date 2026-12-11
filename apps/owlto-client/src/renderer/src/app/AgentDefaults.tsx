import { ChoiceSelect } from '@renderer/components/ui/choice-select'
import { Select } from '@renderer/components/ui/select'
import { Switch } from '@renderer/components/ui/switch'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import {
  type AgentConfig,
  type AgentProvider,
  agentPermissions,
  effortSchema,
  workerBrowserEnabled
} from '../../../shared/agents'
import type { AgentModel, Effort } from '../../../shared/app'
import { permissionChoices } from './permission-choices'
import { SettingRow } from './SettingRow'
import { agentConnection, useAppStore } from './store'

const DEFAULT = '__default__'

/** Models a user can pick. Claude Code's "default" entry is an alias, not a model. */
export function pickableModels(provider: AgentProvider, models: AgentModel[]): AgentModel[] {
  return provider === 'claude-code' ? models.filter((m) => !m.isDefault) : models
}

/** Cursor has no reasoning effort setting. */
export const hasEffort = (provider: AgentProvider) => provider !== 'cursor'

/** The models an agent offers now; empty while it is not connected. */
export function useAgentModels(provider: AgentProvider): AgentModel[] {
  return useAppStore((s) => agentConnection(s, provider).models)
}

/** A model's display name, or the id while the agent has not listed it. */
export function modelName(models: AgentModel[], id: string): string {
  return models.find((m) => m.id === id)?.name ?? id
}

/**
 * A model picker. Its null choice reads `nullLabel`: the agent's own default on the Agents
 * page, or the Agents setting on a project.
 */
export function ModelSelect({
  provider,
  value,
  nullLabel,
  label,
  disabled,
  onChange
}: {
  provider: AgentProvider
  value: string | null
  nullLabel: string
  label: string
  disabled?: boolean
  onChange(model: string | null): void
}) {
  const models = pickableModels(provider, useAgentModels(provider))
  // A saved model the agent no longer lists stays visible, so the choice is not lost silently.
  const listed = value && !models.some((m) => m.id === value)
  return (
    <Select
      className="owlto-agent-select"
      aria-label={label}
      value={value ?? DEFAULT}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value === DEFAULT ? null : event.target.value)}
    >
      <option value={DEFAULT}>{nullLabel}</option>
      {listed ? <option value={value}>{value}</option> : null}
      {models.map((option) => (
        <option key={option.id} value={option.id}>
          {option.name}
        </option>
      ))}
    </Select>
  )
}

/** A reasoning effort picker for one model; empty while the model offers no choice. */
export function EffortSelect({
  provider,
  model,
  value,
  nullLabel,
  label,
  disabled,
  onChange
}: {
  provider: AgentProvider
  /** The model the effort applies to; null is the agent's default model. */
  model: string | null
  value: Effort | null
  nullLabel: string
  label: string
  disabled?: boolean
  onChange(effort: Effort | null): void
}) {
  const { t } = useTranslation()
  const models = useAgentModels(provider)
  const efforts =
    (model ? models.find((m) => m.id === model) : models.find((m) => m.isDefault))?.efforts ?? []
  // Nothing to choose: the cell stays empty rather than showing a disabled picker.
  if (!efforts.length && !value)
    return <span className="owlto-agent-cell-none" aria-hidden="true" />
  return (
    <Select
      className="owlto-agent-select"
      aria-label={label}
      value={value ?? DEFAULT}
      disabled={disabled}
      onChange={(event) =>
        onChange(event.target.value === DEFAULT ? null : effortSchema.parse(event.target.value))
      }
    >
      <option value={DEFAULT}>{nullLabel}</option>
      {value && !efforts.includes(value) ? <option value={value}>{value}</option> : null}
      {efforts.map((option) => (
        <option key={option} value={option}>
          {t(`effort.${option}`, { defaultValue: option })}
        </option>
      ))}
    </Select>
  )
}

/** Saves part of one agent's settings for new workers. */
export function useAgentConfig(provider: AgentProvider) {
  const settings = useAppStore((s) => s.settings)
  const save = useAppStore((s) => s.saveSettings)
  const config = settings.agents[provider]
  function update(next: Partial<AgentConfig> & { browser?: boolean; chrome?: boolean }) {
    const latest = useAppStore.getState().settings
    void save({
      ...latest,
      agents: { ...latest.agents, [provider]: { ...latest.agents[provider], ...next } }
    })
  }
  return { config, settings, update }
}

/** The model, effort, and permission cells of an agent's card on the Agents page. */
export function AgentDefaultCells({ provider }: { provider: AgentProvider }) {
  const { t } = useTranslation()
  const models = useAgentModels(provider)
  const { config, update } = useAgentConfig(provider)
  const agent = t(`agent.${provider}`)
  const nativeDefault = t('nativeDefault', { agent })
  return (
    <>
      <ModelSelect
        provider={provider}
        value={config.model}
        nullLabel={nativeDefault}
        label={t('agentsPage.modelOf', { agent })}
        onChange={(model) =>
          update({
            model,
            effort: model ? (models.find((m) => m.id === model)?.defaultEffort ?? null) : null
          })
        }
      />
      {hasEffort(provider) ? (
        <EffortSelect
          provider={provider}
          model={config.model}
          value={config.effort}
          nullLabel={nativeDefault}
          label={t('agentsPage.effortOf', { agent })}
          onChange={(effort) => update({ effort })}
        />
      ) : (
        <span className="owlto-agent-cell-none" aria-hidden="true" />
      )}
      <ChoiceSelect
        className="owlto-agent-select"
        value={config.permission}
        choices={permissionChoices(t).filter((c) => agentPermissions(provider).includes(c.value))}
        onChange={(permission) => update({ permission })}
      />
    </>
  )
}

/** The tool switches in an agent's card details: Owlto's browser, and Claude in Chrome. */
export function AgentToolRows({ provider }: { provider: AgentProvider }) {
  const { t } = useTranslation()
  const id = useId()
  const { settings, update } = useAgentConfig(provider)
  return (
    <>
      <SettingRow
        label={t('browserTool')}
        htmlFor={`${id}-browser`}
        description={t('browserToolHelp')}
      >
        <Switch
          id={`${id}-browser`}
          checked={workerBrowserEnabled(settings.agents, provider)}
          onCheckedChange={(browser) => update({ browser })}
        />
      </SettingRow>
      {provider === 'claude-code' ? (
        <SettingRow
          label={t('claudeChrome')}
          htmlFor={`${id}-chrome`}
          description={t('claudeChromeHelp')}
        >
          <Switch
            id={`${id}-chrome`}
            checked={settings.agents['claude-code'].chrome}
            onCheckedChange={(chrome) => update({ chrome })}
          />
        </SettingRow>
      ) : null}
    </>
  )
}
