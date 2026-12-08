import { Button } from '@renderer/components/ui/button'
import { SettingsIcon } from '@renderer/components/ui/icons'
import { useTranslation } from 'react-i18next'
import { type AgentProvider, type Failure, providerSchema, type Router } from '../../../shared/app'
import type { RouterEngineId } from '../../../shared/router'
import { agentConnection, isAgentReady, isAgentStarting, useAppStore } from '../app/store'
import { useViewingRemote } from '../remote/viewing'
import { ThreadRow } from './ThreadRow'

const SETUP_FAILURES = [
  'router_model_unconfigured',
  'model_unavailable',
  'router_unavailable',
  'claude_not_connected',
  'cursor_not_connected',
  'antigravity_not_connected',
  'not_connected'
]
export const isSetupFailure = (failure: Failure) => SETUP_FAILURES.includes(failure.code)

type EngineAgent = Exclude<RouterEngineId, 'owlto'>
export type RouterSetupNeed =
  | { kind: 'owlto'; alternate: EngineAgent | null }
  /** The coding agent the Router engine runs on is not connected. */
  | { kind: 'agent'; agent: EngineAgent; alternate: EngineAgent | null; started: boolean }
  /** No coding agent is connected, so no worker can run. */
  | { kind: 'worker'; alternate: null }

/**
 * Every coding agent can run the Router as well as workers; Claude Code and Codex come first.
 * Only a new thread is offered another agent: a started one keeps its own.
 */
const ENGINE_AGENTS: EngineAgent[] = ['claude-code', 'codex', 'cursor', 'antigravity']
/** The agent whose Settings tab resolves a need, or null for the Router page. */
function settingsAgentFor(need: RouterSetupNeed): AgentProvider | null {
  if (need.kind === 'worker') return providerSchema.options[0]
  if (need.kind === 'owlto') return null
  return need.agent
}
/** What stands between the user and a working Router, or null when nothing does. */
export function useRouterSetup(router?: Router): RouterSetupNeed | null {
  const settings = useAppStore((s) => s.settings)
  const claude = useAppStore((s) => s.claude)
  const cursor = useAppStore((s) => s.cursor)
  const antigravity = useAppStore((s) => s.antigravity)
  const connection = useAppStore((s) => s.connection)
  // A paired device's Router runs on that device's settings, which stay there.
  const remote = useViewingRemote()
  if (remote) return null
  const ready = (provider: AgentProvider) =>
    isAgentReady(agentConnection({ claude, cursor, antigravity, connection }, provider))
  // A thread keeps the agent it started on; a new one runs on the agent picked for it.
  const engine = router?.engine ?? settings.router.engine
  const failed = Boolean(router?.error && isSetupFailure(router.error))
  const alternate = router ? null : (ENGINE_AGENTS.find((a) => a !== engine && ready(a)) ?? null)
  if (engine === 'owlto') {
    if (!settings.router.owlto || failed) return { kind: 'owlto', alternate }
  } else if (!ready(engine) || failed)
    return { kind: 'agent', agent: engine, alternate, started: Boolean(router) }
  if (!providerSchema.options.some(ready)) return { kind: 'worker', alternate: null }
  return null
}
/**
 * The agent a setup need is still waiting on as it comes up, or null once nothing is: the
 * app reconnects agents as it starts, so a need for one of them is not settled yet.
 */
export function useStartingAgent(need: RouterSetupNeed | null): AgentProvider | null {
  return useAppStore((s) => {
    if (!need || need.kind === 'owlto') return null
    if (need.kind === 'worker')
      return providerSchema.options.find((p) => isAgentStarting(s, p)) ?? null
    return isAgentStarting(s, need.agent) ? need.agent : null
  })
}
/** While the agent the Router needs comes up: the Router's owl wakes, nothing to do yet. */
export function RouterStarting({ agent }: { agent: AgentProvider }) {
  const { t } = useTranslation()
  return (
    <ThreadRow speaker="router" starting>
      <div className="router-starting" role="status">
        {t('router.starting', { agent: t(`agent.${agent}`) })}
      </div>
    </ThreadRow>
  )
}
const COPY = {
  owlto: { title: 'router.setupTitle', body: 'router.setupBody' },
  agent: { title: 'router.agentSetupTitle', body: 'router.agentSetupBody' },
  worker: { title: 'router.workerSetupTitle', body: 'router.workerSetupBody' }
} as const

/** What the Router still needs, for a thread already underway or a skipped guide. */
export function RouterSetupNotice({ need }: { need: RouterSetupNeed }) {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const save = useAppStore((s) => s.saveSettings)
  const showRouterSettings = useAppStore((s) => s.showRouterSettings)
  const showAgentSettings = useAppStore((s) => s.showAgentSettings)
  const { alternate } = need
  const agent = need.kind === 'agent' ? t(`agent.${need.agent}`) : ''
  function switchToAlternate() {
    if (need.alternate)
      void save({
        ...settings,
        router: { ...settings.router, engine: need.alternate, model: null }
      })
  }
  return (
    <ThreadRow speaker="router">
      <div className="router-setup-notice">
        <strong>{t(COPY[need.kind].title, { agent })}</strong>
        <p>
          {t(
            need.kind === 'agent' && need.started
              ? 'router.agentSetupBodyStarted'
              : COPY[need.kind].body,
            {
              agent
            }
          )}
        </p>
        <div>
          {alternate ? (
            <Button size="sm" onClick={switchToAlternate}>
              {t('router.useAgent', { agent: t(`agent.${alternate}`) })}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant={alternate ? 'outline' : 'default'}
            onClick={() => {
              const agent = settingsAgentFor(need)
              if (agent) showAgentSettings(agent)
              else showRouterSettings('router')
            }}
          >
            <SettingsIcon size={16} />
            {t('router.openSettings')}
          </Button>
        </div>
      </div>
    </ThreadRow>
  )
}
