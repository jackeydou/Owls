import {
  type AgentLatestVersions,
  type AgentUpdate,
  availableAgentUpdates
} from '@owlto/sdk/shared/agent-updates'
import type { AgentProvider, Failure } from '@owlto/sdk/shared/app'
import { useMemo } from 'react'
import { create } from 'zustand'
import { UIError, uiFailure } from '../app/failures'
import { agentConnection, useAppStore } from '../app/store'

type State = {
  latest: AgentLatestVersions
  /** The last failed update of each agent, shown under its row until it is tried again. */
  failures: Partial<Record<AgentProvider, Failure>>
  /** Agents updated while the reminder was open; their rows stay, marked done, until it closes. */
  updated: AgentProvider[]
  load(): Promise<void>
  update(provider: AgentProvider): Promise<'done'>
  /** Forgets the updated rows and failures once the reminder closes. */
  settle(): void
}

export const useAgentUpdatesStore = create<State>((set) => ({
  latest: { versions: {}, checkedAt: null },
  failures: {},
  updated: [],
  load: async () => {
    const reply = await window.owlto.agentLatestVersions(false).catch(() => null)
    if (reply?.ok) set({ latest: reply.value })
  },
  update: async (provider) => {
    set((state) => ({ failures: { ...state.failures, [provider]: undefined } }))
    try {
      const reply = await window.owlto.updateAgent(provider)
      if (!reply.ok) throw new UIError(reply.error)
      set((state) => ({ updated: [...state.updated.filter((p) => p !== provider), provider] }))
      return 'done'
    } catch (error) {
      set((state) => ({ failures: { ...state.failures, [provider]: uiFailure(error) } }))
      throw error
    }
  },
  settle: () => set({ failures: {}, updated: [] })
}))

/**
 * How often the sidebar asks; the host reads the publishers only every few
 * hours and answers from its copy in between.
 */
const CHECK_INTERVAL_MS = 60 * 60_000

/** Asks now and then every hour for the newest agent releases; the return stops it. */
export function watchAgentUpdates(): () => void {
  const read = () => void useAgentUpdatesStore.getState().load()
  read()
  const timer = setInterval(read, CHECK_INTERVAL_MS)
  return () => clearInterval(timer)
}

/** The connected agents with a newer release; a reconnect after updating drops the row. */
export function useAgentUpdates(): AgentUpdate[] {
  const latest = useAgentUpdatesStore((s) => s.latest)
  const connection = useAppStore((s) => s.connection)
  const claude = useAppStore((s) => s.claude)
  const cursor = useAppStore((s) => s.cursor)
  const antigravity = useAppStore((s) => s.antigravity)
  return useMemo(
    () =>
      availableAgentUpdates(
        (provider) => agentConnection({ connection, claude, cursor, antigravity }, provider),
        latest
      ),
    [latest, connection, claude, cursor, antigravity]
  )
}
