import type { MemoryProvider } from '@owlto/sdk/shared/memory'
import { dreamingProvider, memoryProviderSchema } from '@owlto/sdk/shared/memory'
import { Select } from '@renderer/components/ui/select'
import { useTranslation } from 'react-i18next'
import { SettingRow } from './SettingRow'
import { useAppStore } from './store'

/** An agent choice (null follows a default) with a model for each agent. */
export type AgentModelChoice = {
  provider: MemoryProvider | null
  claudeModel: string | null
  codexModel: string | null
}

/**
 * Two setting rows for work that runs on the user's Claude Code or Codex: which agent, and
 * which of its models. The model list is the chosen agent's, and a disconnected agent says so.
 */
export function AgentModelRows({
  id,
  value,
  onChange,
  labels
}: {
  /** Prefix for the controls' ids. */
  id: string
  value: AgentModelChoice
  onChange: (next: Partial<AgentModelChoice>) => void
  labels: {
    provider: string
    /** The null choice's label; `{{agent}}` is the agent it resolves to. */
    providerDefault: string
    model: string
    providerHelp?: string
    modelHelp?: string
  }
}) {
  const { t } = useTranslation()
  const engine = useAppStore((s) => s.settings.router.engine)
  const claude = useAppStore((s) => s.claude)
  const codex = useAppStore((s) => s.connection)
  const provider = dreamingProvider(value.provider, engine)
  const connection = provider === 'claude-code' ? claude : codex
  const disconnected =
    connection.status === 'ready'
      ? null
      : t(provider === 'claude-code' ? 'memory.claudeDisconnected' : 'memory.codexDisconnected')
  return (
    <>
      <SettingRow
        label={labels.provider}
        htmlFor={`${id}-provider`}
        description={labels.providerHelp}
      >
        <Select
          id={`${id}-provider`}
          value={value.provider ?? ''}
          onChange={(event) =>
            onChange({
              provider: event.target.value ? memoryProviderSchema.parse(event.target.value) : null
            })
          }
        >
          <option value="">
            {t(labels.providerDefault, { agent: t(`agent.${dreamingProvider(null, engine)}`) })}
          </option>
          {memoryProviderSchema.options.map((option) => (
            <option value={option} key={option}>
              {t(`agent.${option}`)}
            </option>
          ))}
        </Select>
      </SettingRow>
      <SettingRow
        label={labels.model}
        htmlFor={`${id}-model`}
        description={disconnected ?? labels.modelHelp}
      >
        <Select
          id={`${id}-model`}
          value={(provider === 'claude-code' ? value.claudeModel : value.codexModel) ?? ''}
          onChange={(event) => {
            const model = event.target.value || null
            onChange(provider === 'claude-code' ? { claudeModel: model } : { codexModel: model })
          }}
        >
          <option value="">{t('memory.model.default')}</option>
          {connection.models
            .filter((m) => provider !== 'claude-code' || !m.isDefault)
            .map((m) => (
              <option value={m.id} key={m.id}>
                {m.name}
              </option>
            ))}
        </Select>
      </SettingRow>
    </>
  )
}
