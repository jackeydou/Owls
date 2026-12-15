import { type AgentProvider, providerSchema } from '../../shared/agents.js'
import type { AppEvent, AppSettings } from '../../shared/app.js'
import { defaultRouterSettings } from '../../shared/router.js'
import type { OwltoStore } from './store.js'

/** A new database gets one invitation, consumed even if the window reloads. */
export function startupGuide(firstRun: boolean) {
  let pending = firstRun
  return ({ guide, onboarding }: Pick<AppSettings, 'guide' | 'onboarding'>) => {
    const show = pending && !guide.hidden && onboarding === 'pending'
    pending = false
    return show
  }
}

const connectionProviders = {
  connection: 'codex',
  'claude-connection': 'claude-code',
  'cursor-connection': 'cursor',
  'antigravity-connection': 'antigravity'
} as const

/** Commit the first usable default before publishing readiness, even if setup has closed.
 * A concurrent connection to the factory default gets a chance to finish first. */
export function withInitialRouter(
  store: Pick<OwltoStore, 'settings' | 'saveSettings'>,
  emit: (event: AppEvent) => void
) {
  if (!store.settings().initialRouterPending) return emit
  const ready = new Set<AgentProvider>()
  let waiting = false
  let pending = true
  return (event: AppEvent) => {
    if (pending && 'connection' in event) {
      const agent = connectionProviders[event.type]
      const { status, account } = event.connection
      if (agent === defaultRouterSettings.engine) waiting = status === 'connecting'
      if (status === 'ready' && account.kind !== 'signed-out') ready.add(agent)
      else ready.delete(agent)
      if (!waiting && ready.size) {
        const settings = store.settings()
        const { router } = settings
        const choice = providerSchema.options.find((p) => ready.has(p))
        if (
          choice &&
          router.engine !== 'owlto' &&
          settings.initialRouterPending &&
          router.engine === defaultRouterSettings.engine &&
          router.model === null
        ) {
          const engine = ready.has(router.engine) ? router.engine : choice
          store.saveSettings({
            ...settings,
            initialRouterPending: false,
            router: { ...router, engine }
          })
          emit({ type: 'initial-router', engine })
        }
        pending = false
      }
    }
    emit(event)
  }
}
