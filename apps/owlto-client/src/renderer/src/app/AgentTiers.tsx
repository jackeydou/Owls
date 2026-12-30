import {
  type AgentProvider,
  type AgentTier,
  type AgentTiers,
  providerSchema,
  TIER_LIMIT
} from '@owlto/sdk/shared/agents'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { IconButton } from '@renderer/components/ui/icon-button'
import { CircleHelpIcon, PlusIcon, XIcon } from '@renderer/components/ui/icons'
import { Ladder } from '@renderer/components/ui/ladder'
import { MenuContent } from '@renderer/components/ui/menu'
import { ModelPicker, type ModelPickerCopy } from '@renderer/components/ui/model-picker'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { AgentIcon } from '../router/AgentIcon'
import { EffortSelect, hasEffort, pickableModels, useAgentModels } from './AgentDefaults'
import { useRankedCopy } from './ranked-copy'

function useModelPickerCopy(): ModelPickerCopy {
  const { t } = useTranslation()
  return useMemo(
    () => ({
      search: t('modelPicker.search'),
      noMatch: t('modelPicker.noMatch'),
      standard: t('modelPicker.standard'),
      defaults: t('modelPicker.defaults'),
      more: (count) => t('modelPicker.more', { count })
    }),
    [t]
  )
}

/** The model tiers' heading, with a help mark that says how the Router uses them. */
export function TiersHeading() {
  const { t } = useTranslation()
  return (
    <h3 className="owlto-settings-heading owlto-tiers-heading">
      {t('agentsPage.tiers')}
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className="owlto-tiers-help" aria-label={t('agentsPage.tiersHelp')}>
            <CircleHelpIcon size={15} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">{t('agentsPage.tiersHelp')}</TooltipContent>
      </Tooltip>
    </h3>
  )
}

/** One tier's agent, model, and effort; a null model or effort is the agent's own default. */
function TierCells({
  tier,
  disabled,
  onChange
}: {
  tier: AgentTier
  disabled: boolean
  onChange(tier: AgentTier): void
}) {
  const { t } = useTranslation()
  const copy = useModelPickerCopy()
  const { provider } = tier
  const models = useAgentModels(provider)
  const agent = t(`agent.${provider}`)
  const nativeDefault = t('nativeDefault', { agent })
  return (
    <>
      <span className="owlto-agent-name">
        <AgentIcon provider={provider} />
        <strong>{agent}</strong>
      </span>
      <ModelPicker
        className="owlto-agent-select"
        value={tier.model}
        options={pickableModels(provider, models).map((m) => ({ id: m.id, name: m.name }))}
        nullLabel={nativeDefault}
        label={t('agentsPage.modelOf', { agent })}
        copy={copy}
        disabled={disabled}
        onChange={(model) =>
          onChange({
            ...tier,
            model,
            // A new model starts on its own default effort.
            effort: model ? (models.find((m) => m.id === model)?.defaultEffort ?? null) : null
          })
        }
      />
      {hasEffort(provider) ? (
        <EffortSelect
          provider={provider}
          model={tier.model}
          value={tier.effort}
          nullLabel={nativeDefault}
          label={t('agentsPage.effortOf', { agent })}
          disabled={disabled}
          onChange={(effort) => onChange({ ...tier, effort })}
        />
      ) : (
        <span className="owlto-agent-cell-none" aria-hidden="true" />
      )}
    </>
  )
}

/** The dashed row under the tiers that adds one: pick an agent, then its model in the row. */
function AddTier({
  ready,
  disabled,
  onAdd
}: {
  ready: readonly AgentProvider[]
  disabled: boolean
  onAdd(provider: AgentProvider): void
}) {
  const { t } = useTranslation()
  return (
    <div className="owlto-tier-add">
      <span aria-hidden="true" />
      <DropdownMenu.Root>
        <DropdownMenu.Trigger className="owlto-tier-add-button" disabled={disabled}>
          <PlusIcon size={14} aria-hidden />
          {t('agentsPage.addTier')}
        </DropdownMenu.Trigger>
        <MenuContent align="start" className="p-1.5">
          {providerSchema.options.map((provider) => (
            <DropdownMenu.Item
              key={provider}
              disabled={!ready.includes(provider)}
              className="owlto-tier-add-option"
              onSelect={() => onAdd(provider)}
            >
              <AgentIcon provider={provider} />
              {t(`agent.${provider}`)}
            </DropdownMenu.Item>
          ))}
        </MenuContent>
      </DropdownMenu.Root>
    </div>
  )
}

/**
 * The model tiers: (agent, model, effort) rows from the hardest tasks at the top to the
 * easiest at the bottom. Rows can be dragged, removed, and added; an agent may repeat.
 * Disabled, the rows show dimmed and nothing can change.
 */
export function TierList({
  tiers,
  ready,
  disabled = false,
  onChange
}: {
  tiers: AgentTiers
  /** The connected agents, which new rows can use. */
  ready: readonly AgentProvider[]
  disabled?: boolean
  onChange(tiers: AgentTiers): void
}) {
  const { t } = useTranslation()
  const copy = useRankedCopy()
  // Rows have no id of their own (the same agent and model may repeat), so each row gets a
  // key that follows it through drags, adds, and removes. An index would hand the dragged
  // row's key to another row on drop, and dnd-kit would animate it back from its old place.
  const rowKeys = useRef<string[]>([])
  const added = useRef(0)
  const keys =
    rowKeys.current.length === tiers.length ? rowKeys.current : tiers.map((_, i) => `tier-${i}`)
  function change(next: AgentTiers, nextKeys: string[]) {
    rowKeys.current = nextKeys
    onChange(next)
  }
  return (
    <div className="owlto-tiers">
      <span className="owlto-tier-end harder" aria-hidden="true">
        {t('agentsPage.harder')}
      </span>
      <Ladder
        label={t('agentsPage.tiers')}
        copy={copy}
        disabled={disabled}
        header={
          <div className="owlto-agent-columns tiers">
            <span />
            <span>{t('model')}</span>
            <span>{t('effort')}</span>
            <span />
          </div>
        }
        items={tiers.map((tier, index) => {
          const name = t('agentsPage.tierName', {
            position: index + 1,
            agent: t(`agent.${tier.provider}`)
          })
          return {
            id: keys[index],
            label: name,
            content: (
              <div className="owlto-agent-columns tiers">
                <TierCells
                  tier={tier}
                  disabled={disabled}
                  onChange={(next) =>
                    change(
                      tiers.map((row, i) => (i === index ? next : row)),
                      keys
                    )
                  }
                />
                <span className="owlto-agent-actions">
                  {disabled ? null : (
                    <IconButton
                      size="icon"
                      icon={<XIcon size={15} />}
                      label={t('agentsPage.removeTier', { position: index + 1 })}
                      tooltip={t('agentsPage.removeTier', { position: index + 1 })}
                      disabled={tiers.length === 1}
                      onClick={() =>
                        change(
                          tiers.filter((_, i) => i !== index),
                          keys.filter((_, i) => i !== index)
                        )
                      }
                    />
                  )}
                </span>
              </div>
            )
          }
        })}
        onReorder={(ids) =>
          change(
            ids.map((key) => tiers[keys.indexOf(key)]),
            ids
          )
        }
      />
      <span className="owlto-tier-end easier" aria-hidden="true">
        {t('agentsPage.easier')}
      </span>
      {disabled ? null : (
        <AddTier
          ready={ready}
          disabled={tiers.length >= TIER_LIMIT}
          onAdd={(provider) => {
            added.current += 1
            change(
              [...tiers, { provider, model: null, effort: null }],
              [...keys, `added-${added.current}`]
            )
          }}
        />
      )}
    </div>
  )
}
