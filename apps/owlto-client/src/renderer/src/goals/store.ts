import type { Reply } from '@owlto/sdk/shared/app'
import type { Goal, GoalAction } from '@owlto/sdk/shared/goals'
import { create } from 'zustand'
import { UIError, uiFailure } from '../app/failures'
import { useRouterStore } from '../router/store'

function unwrap<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new UIError(reply.error)
  return reply.value
}

type State = {
  /** Each watched channel's goals in panel order; absent until the first read answers. */
  byChannel: Record<string, Goal[]>
  /** Channels whose floating goal card the user folded into the top bar. */
  folded: Record<string, boolean>
  load(channelId: string): Promise<void>
  /** Throws a UIError the caller shows; the list refreshes from the change event. */
  act(action: GoalAction): Promise<void>
  setFolded(channelId: string, folded: boolean): void
}

/** Newer reads win per channel, so a slow reply cannot replace a newer one. */
const generations = new Map<string, number>()

export const useGoalsStore = create<State>((set) => ({
  byChannel: {},
  folded: {},
  load: async (channelId) => {
    const current = (generations.get(channelId) ?? 0) + 1
    generations.set(channelId, current)
    const reply = await window.owlto.goals.list(channelId).catch(() => null)
    if (generations.get(channelId) !== current || !reply?.ok) return
    set((s) => ({ byChannel: { ...s.byChannel, [channelId]: reply.value } }))
  },
  act: async (action) => {
    unwrap(await window.owlto.goals.act(action))
  },
  setFolded: (channelId, folded) => set((s) => ({ folded: { ...s.folded, [channelId]: folded } }))
}))

/** Runs a goal action from a button; a failure shows in the shared error toast. */
export async function goalAction(action: GoalAction): Promise<'quiet'> {
  try {
    await useGoalsStore.getState().act(action)
  } catch (error) {
    useRouterStore.setState({ error: uiFailure(error) })
  }
  return 'quiet'
}

/** Reads one channel's goals now and on every change to them. The return stops it. */
export function watchGoals(channelId: string): () => void {
  const { load } = useGoalsStore.getState()
  void load(channelId)
  return window.owlto.goals.onChanged((changed) => {
    if (changed === channelId) void load(channelId)
  })
}

const EMPTY: Goal[] = []
/** A channel's goals, or none before they load. */
export function useChannelGoals(channelId: string | null): Goal[] {
  return useGoalsStore((s) => (channelId ? (s.byChannel[channelId] ?? EMPTY) : EMPTY))
}
