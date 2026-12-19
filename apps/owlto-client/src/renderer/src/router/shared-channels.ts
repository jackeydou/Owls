import type { Reply, Router, ThreadItem } from '@owlto/sdk/shared/app'
import { channelsOf, mergedThreads } from '@owlto/sdk/shared/conversation'
import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { UIError } from '../app/failures'
import { useAppStore } from '../app/store'
import { backendFor } from '../remote/backend'
import { useDeviceFilter, useFleetMode, useFleetStore } from '../remote/fleet'
import { useRemoteStore } from '../remote/store'
import { useViewingStore, viewingDevice } from '../remote/viewing'
import { type DeviceChannel, useAllChannels } from './all-channels'
import { useRouterStore } from './store'

/**
 * Channels are stored per device, so there is no shared id: the user's devices' channels of
 * the same name are one channel, as projects of the same name are one project.
 */
export const channelKey = (name: string): string => name.trim().toLocaleLowerCase()

/** One channel as the user thinks of it: its copy on every device that has one. */
export type SharedChannel = {
  key: string
  name: string
  /** The shown device's copy first, if it has one, then the others by device name. */
  copies: DeviceChannel[]
}

/** The sidebar's channels, one entry a name, in the order their first copies come. */
export function useSharedChannels(): SharedChannel[] {
  const all = useAllChannels()
  return useMemo(() => {
    const shared = new Map<string, SharedChannel>()
    for (const copy of all) {
      const name = copy.channel.channel?.name ?? ''
      const key = channelKey(name)
      const entry = shared.get(key)
      if (entry) entry.copies.push(copy)
      else shared.set(key, { key, name, copies: [copy] })
    }
    return [...shared.values()]
  }, [all])
}

/** The other devices' copies of a channel the window shows, by device name. */
export function useOtherCopies(channel: Router | null): DeviceChannel[] {
  const all = useAllChannels()
  return useMemo(() => {
    if (!channel?.channel) return []
    const key = channelKey(channel.channel.name)
    return all.filter(
      (copy) => !copy.viewed && channelKey(copy.channel.channel?.name ?? '') === key
    )
  }, [all, channel])
}

function unwrap<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new UIError(reply.error)
  return reply.value
}

/**
 * Makes a copy of a channel on one device: the same name, and the instructions of a copy
 * that has them, so the new copy's threads follow the same rules. `owner` null is this Mac.
 */
export async function copyChannel(
  owner: string | null,
  source: Router,
  greeting: string
): Promise<Router> {
  const api = backendFor(owner)
  const name = source.channel?.name ?? ''
  let made = unwrap(await api.createChannel({ name, greeting }))
  const instructions = source.channel?.instructions
  if (instructions) made = unwrap(await api.updateChannel({ routerId: made.id, instructions }))
  if (owner === viewingDevice()) useRouterStore.getState().router(made)
  return made
}

/**
 * Renames a channel or replaces its instructions on every other device's copy that is
 * online, after the shown device's copy has saved it. A device that is offline keeps its
 * old copy until the user edits the channel again.
 */
export async function updateOtherCopies(
  copies: DeviceChannel[],
  change: { name?: string; instructions?: string }
): Promise<void> {
  await Promise.allSettled(
    copies
      .filter((copy) => copy.online)
      .map((copy) => backendFor(copy.owner).updateChannel({ routerId: copy.channel.id, ...change }))
  )
}

/** Another device's thread items, loaded through that device and kept by thread id. */
type CopyItems = {
  items: Record<string, ThreadItem[]>
  /** The thread version each list was loaded at, so a newer version loads again. */
  revs: Record<string, number>
}
export const useCopyItemsStore = create<CopyItems>(() => ({ items: {}, revs: {} }))

/** Loads in flight, by thread id and version, so a render during one does not start another. */
const loading = new Set<string>()

async function loadCopyThread(owner: string | null, router: Router): Promise<void> {
  const key = `${router.id}@${router.rev}`
  if (loading.has(key)) return
  loading.add(key)
  const reply = await backendFor(owner)
    .threadItems({ routerId: router.id, after: 0 })
    .finally(() => loading.delete(key))
  if (!reply.ok) return
  useCopyItemsStore.setState((state) => ({
    items: { ...state.items, [router.id]: reply.value },
    revs: { ...state.revs, [router.id]: router.rev }
  }))
}

/**
 * The other devices' copies of the shown channel: each copy's inbox and latest threads, with
 * their items loaded from the device that runs them. A thread loads again when its version
 * changes; a device that is offline shows what was loaded before.
 */
export function useCopyThreads(copies: DeviceChannel[], limit: number) {
  const threads = useMemo(
    () =>
      copies.flatMap((copy) =>
        mergedThreads(copy.routers, copy.channel, limit).threads.map((router) => ({
          router,
          copy
        }))
      ),
    [copies, limit]
  )
  const revs = useCopyItemsStore((s) => s.revs)
  const items = useCopyItemsStore((s) => s.items)
  useEffect(() => {
    for (const { router, copy } of threads) {
      if (!copy.online || revs[router.id] === router.rev) continue
      void loadCopyThread(copy.owner, router)
    }
  }, [threads, revs])
  return { threads, items }
}

/** A device the shown channel's messages can run on. */
export type ChannelTarget = {
  /** The device as the backend names it: null for this Mac, else a paired device's id. */
  owner: string | null
  viewed: boolean
  online: boolean
  /** The device's copy of the channel; null until a message sent there makes one. */
  copy: Router | null
}

/**
 * Where the shown channel's messages can run: the shown device first, then every other
 * device that runs one conversation, by name. A device without a copy gets one when the
 * user first sends there.
 */
export function useChannelTargets(channel: Router | null): ChannelTarget[] {
  const fleet = useFleetMode()
  const overview = useRemoteStore((s) => s.overview)
  const viewing = useViewingStore((s) => s.deviceId)
  const filter = useDeviceFilter()
  const local = useFleetStore((s) => s.local)
  const remote = useFleetStore((s) => s.remote)
  const localSingle = useAppStore((s) => s.settings.features.singleThread)
  return useMemo(() => {
    if (!channel?.channel) return []
    const shown: ChannelTarget = { owner: viewing, viewed: true, online: true, copy: channel }
    if (!fleet || !overview) return [shown]
    const key = channelKey(channel.channel.name)
    const viewedId = viewing ?? overview.deviceId
    const devices = [
      { id: overview.deviceId, name: overview.deviceName, online: true },
      ...overview.devices.map((d) => ({
        id: d.deviceId,
        name: d.name,
        online: d.status === 'online'
      }))
    ]
      .filter((d) => d.id !== viewedId && (!filter || filter.includes(d.id)))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    const others = devices.flatMap((device): ChannelTarget[] => {
      const owner = device.id === overview.deviceId ? null : device.id
      const threads = owner ? remote[owner] : local
      if (!threads || !(owner ? threads.singleThread : localSingle)) return []
      const own = threads.routers.filter((r) => r.deviceId === device.id)
      const copy = channelsOf(own).find((r) => channelKey(r.channel?.name ?? '') === key) ?? null
      return [{ owner, viewed: false, online: device.online, copy }]
    })
    return [shown, ...others]
  }, [channel, fleet, overview, viewing, filter, local, remote, localSingle])
}

/**
 * Sends a message to the shown channel's copy on another device, which runs it there. A
 * device without a copy gets one first, with the shown copy's name and instructions.
 */
export async function sendToCopy(
  target: ChannelTarget,
  source: Router,
  text: string,
  greeting: string
): Promise<void> {
  const copy = target.copy ?? (await copyChannel(target.owner, source, greeting))
  unwrap(
    await backendFor(target.owner).sendRouter({
      routerId: copy.id,
      commandId: crypto.randomUUID(),
      text
    })
  )
}
