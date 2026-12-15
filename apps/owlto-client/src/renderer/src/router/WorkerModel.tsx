import type { AgentProvider } from '@owlto/sdk/shared/agents'
import type { Effort } from '@owlto/sdk/shared/app'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useTranslation } from 'react-i18next'
import { hasEffort, pickableModels, useAgentModels } from '../app/AgentDefaults'

/**
 * The model and reasoning effort a worker runs on, as one muted label in its bar.
 * A null model or effort is the agent's own default: the default model's name when the
 * agent lists one as a real model, and that model's default effort.
 */
export function WorkerModel({
  provider,
  model,
  effort
}: {
  provider: AgentProvider
  model: string | null
  effort: Effort | null
}) {
  const { t } = useTranslation()
  const models = useAgentModels(provider)
  const agent = t(`agent.${provider}`)
  const entry = model ? models.find((m) => m.id === model) : models.find((m) => m.isDefault)
  // Claude Code's default entry is an alias, not a model, so its name would mislead.
  const named = entry && pickableModels(provider, [entry]).length ? entry : undefined
  const modelName = model ? (named?.name ?? model) : (named?.name ?? t('threadAgent.defaultModel'))
  const shown = hasEffort(provider) ? (effort ?? entry?.defaultEffort ?? null) : null
  const effortName = shown ? t(`effort.${shown}`, { defaultValue: shown }) : null
  const label = effortName ? `${modelName} · ${effortName}` : modelName
  const detail = effortName
    ? t('worker.modelWithEffort', { agent, model: modelName, effort: effortName })
    : t('worker.model', { agent, model: modelName })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: focus shows the full model name when the label is cut. */}
        <span className="worker-model" tabIndex={0}>
          {label}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{detail}</TooltipContent>
    </Tooltip>
  )
}
