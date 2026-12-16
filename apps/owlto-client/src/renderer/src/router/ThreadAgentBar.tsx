import type { AgentModel, Router } from '@owlto/sdk/shared/app'
import { BUILTIN_ROUTER_ENABLED, type RouterEngineId } from '@owlto/sdk/shared/router'
import { CheckIcon, ChevronDownIcon, LockIcon } from '@renderer/components/ui/icons'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@renderer/components/ui/menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { OwlAvatar } from '../app/OwlAvatar'
import { agentConnection, isAgentReady, useAppStore } from '../app/store'
import { NewThreadDevice } from '../remote/NewThreadDevice'
import { useViewingRemote } from '../remote/viewing'
import { useSingleThread, useViewedSingleThread } from './single-thread'
import './thread-agent-bar.css'

type EngineAgent = Exclude<RouterEngineId, 'owlto'>
/** The agents a thread's Router can run on, in the order the menu lists them. */
const ENGINE_AGENTS: EngineAgent[] = ['claude-code', 'codex', 'cursor', 'antigravity']
const isAgent = (engine: RouterEngineId): engine is EngineAgent => engine !== 'owlto'

/** The models the bar offers for an agent; the agent's own default stands for itself. */
function useEngineModels(engine: RouterEngineId): AgentModel[] {
  return useAppStore(
    useShallow((s) => {
      if (!isAgent(engine)) return EMPTY
      const models = agentConnection(s, engine).models
      // Codex lists its default as a model of its own; the others mark it.
      return engine === 'codex' ? models : models.filter((m) => !m.isDefault)
    })
  )
}
const EMPTY: AgentModel[] = []

function useEngineLabels(engine: RouterEngineId, model: string | null) {
  const { t } = useTranslation()
  const models = useEngineModels(engine)
  const agent = isAgent(engine) ? t(`agent.${engine}`) : t('routerSettings.engine.owlto')
  const modelName = model
    ? (models.find((m) => m.id === model)?.name ?? model)
    : t('threadAgent.defaultModel')
  return { agent, modelName, models }
}

/**
 * Pinned to the bottom of the thread page, outside its scrolling: what the thread runs on.
 * A new thread picks its Router's agent and model, and its device when Macs are paired;
 * the agent pick becomes the next new thread's default. Once the thread exists they are
 * fixed and only shown.
 */
export function ThreadBar({ router }: { router: Router | undefined }) {
  const { t } = useTranslation()
  // The device list in this Mac's sidebar picks the device, and a device that runs one
  // conversation has no new thread to place.
  const viewedSingle = useViewedSingleThread()
  const single = useSingleThread() || viewedSingle
  return (
    <div className="thread-bar">
      {/* biome-ignore lint/a11y/useSemanticElements: a labelled toolbar of menu buttons, not a form fieldset. */}
      <div className="thread-bar-pill" role="group" aria-label={t('threadAgent.label')}>
        <ThreadAgent router={router} />
        {single ? null : <NewThreadDevice router={router} />}
      </div>
    </div>
  )
}

function ThreadAgent({ router }: { router: Router | undefined }) {
  const remote = useViewingRemote()
  if (router) return <LockedAgent engine={router.engine} model={router.model} />
  // A paired device's agents are not visible here; its new threads take its own default.
  if (remote) return null
  return <AgentPicker />
}

function LockedAgent({ engine, model }: { engine: RouterEngineId; model: string | null }) {
  const { t } = useTranslation()
  const { agent, modelName } = useEngineLabels(engine, model)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: focus shows why the choice is fixed. */}
        <span className="thread-agent-bar locked" tabIndex={0}>
          <span className="thread-agent-chip">
            {isAgent(engine) ? <OwlAvatar speaker={engine} /> : null}
            <span>{agent}</span>
          </span>
          {isAgent(engine) ? <span className="thread-agent-chip">{modelName}</span> : null}
          <LockIcon size={12} className="thread-agent-lock" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{t('threadAgent.locked')}</TooltipContent>
    </Tooltip>
  )
}

export function AgentPicker() {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const save = useAppStore((s) => s.saveSettings)
  const ready = useAppStore(
    useShallow((s) => ENGINE_AGENTS.filter((agent) => isAgentReady(agentConnection(s, agent))))
  )
  const { engine, model } = settings.router
  const { agent, modelName, models } = useEngineLabels(engine, model)
  const engines: RouterEngineId[] =
    BUILTIN_ROUTER_ENABLED || engine === 'owlto' ? ['owlto', ...ENGINE_AGENTS] : ENGINE_AGENTS
  const pick = (next: { engine: RouterEngineId; model: string | null }) => {
    if (next.engine === engine && next.model === model) return
    void save({ ...settings, router: { ...settings.router, ...next } })
  }
  return (
    <div className="thread-agent-bar">
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            className="thread-agent-chip"
            aria-label={t('threadAgent.choose', { agent })}
          >
            {isAgent(engine) ? <OwlAvatar speaker={engine} /> : null}
            <span>{agent}</span>
            <ChevronDownIcon size={12} aria-hidden />
          </button>
        </MenuTrigger>
        <MenuContent align="start" className="thread-agent-menu min-w-[200px]">
          {engines.map((choice) => {
            const connected = !isAgent(choice) || ready.includes(choice)
            return (
              <MenuItem
                key={choice}
                disabled={!connected}
                // Another agent starts on its own default model.
                onSelect={() => pick({ engine: choice, model: choice === engine ? model : null })}
              >
                {isAgent(choice) ? <OwlAvatar speaker={choice} /> : null}
                <span className="min-w-0 flex-1 truncate">
                  {isAgent(choice) ? t(`agent.${choice}`) : t('routerSettings.engine.owlto')}
                </span>
                {connected ? null : (
                  <small className="text-muted-foreground">{t('threadAgent.notConnected')}</small>
                )}
                {choice === engine ? <CheckIcon size={14} /> : null}
              </MenuItem>
            )
          })}
        </MenuContent>
      </Menu>
      {/* The built-in engine's model is set in Settings with its key. */}
      {isAgent(engine) ? (
        <Menu>
          <MenuTrigger asChild>
            <button
              type="button"
              className="thread-agent-chip"
              aria-label={t('threadAgent.chooseModel', { model: modelName })}
            >
              <span>{modelName}</span>
              <ChevronDownIcon size={12} aria-hidden />
            </button>
          </MenuTrigger>
          <MenuContent align="start" className="thread-agent-menu min-w-[200px]">
            <MenuItem onSelect={() => pick({ engine, model: null })}>
              <span className="min-w-0 flex-1 truncate">{t('threadAgent.defaultModel')}</span>
              {model === null ? <CheckIcon size={14} /> : null}
            </MenuItem>
            {models.map((m) => (
              <MenuItem key={m.id} onSelect={() => pick({ engine, model: m.id })}>
                <span className="min-w-0 flex-1 truncate">{m.name}</span>
                {m.id === model ? <CheckIcon size={14} /> : null}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      ) : null}
    </div>
  )
}
