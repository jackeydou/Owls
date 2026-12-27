import type { Router } from '@owlto/sdk/shared/app'
import { channelsOf, isOwnThread } from '@owlto/sdk/shared/conversation'
import type { RouterWorker } from '@owlto/sdk/shared/router'
import { CHANNEL_INSTRUCTIONS_LIMIT, CHANNEL_NAME_LIMIT } from '@owlto/sdk/shared/router'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  EllipsisIcon,
  HashIcon,
  HashtagIcon,
  LaptopIcon,
  PlusIcon
} from '@renderer/components/ui/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger
} from '@renderer/components/ui/menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { type FleetThreadState, threadState, useFleetMode, useFleetStore } from '../remote/fleet'
import { useRemoteStore } from '../remote/store'
import { useViewingStore, viewingDevice } from '../remote/viewing'
import { byRecent, threadTitle, useThreadTitle } from './activity'
import { useRouterStore } from './store'
import { ThreadTitleEditor } from './ThreadTitleEditor'
import './channels.css'

/** The shown device's channels, in the order they were created. */
export function useChannels(): Router[] {
  const routers = useRouterStore((s) => s.routers)
  return useMemo(() => channelsOf(routers), [routers])
}

/** The channel the window shows, or null for the main conversation. */
export function useCurrentChannel(): Router | null {
  const threadId = useAppStore((s) => s.threadId)
  return useRouterStore((s) => s.routers.find((r) => r.id === threadId && r.channel) ?? null)
}

/** The busiest state among some threads: waiting on the user first, then running. */
function busiest(states: FleetThreadState[]): FleetThreadState {
  return states.includes('wait') ? 'wait' : states.includes('run') ? 'run' : null
}
/**
 * The busiest state of a device's General: its threads outside channels and Threads, whose
 * rows show their own state.
 */
export function conversationState(threads: {
  routers: Router[]
  workers: RouterWorker[]
}): FleetThreadState {
  return busiest(
    threads.routers
      .filter((r) => !r.channel && !r.channelId && !r.manual)
      .map((r) => threadState(r, threads.workers))
  )
}

/** A channel row shows its busiest thread. */
function channelState(channel: Router, threads: ChannelGroup['threads']): FleetThreadState {
  return busiest(
    threads.routers
      .filter((r) => r.id === channel.id || r.channelId === channel.id)
      .map((r) => threadState(r, threads.workers))
  )
}

/**
 * One device's channels in the sidebar. Each channel lives on its device: its instructions,
 * threads, message router, and workers run there, and this Mac only lists it and opens it.
 */
type ChannelGroup = {
  /** The device as the backend names it: null for this Mac. */
  owner: string | null
  /** The device's id, this Mac's own included; it keys the group's fold. */
  key: string
  name: string
  status: 'online' | 'connecting' | 'offline'
  /**
   * A paired Mac's General and threads, around its channels: whether it has General (an
   * older Mac may list only threads) and its own threads, empty while it hides them. Null
   * for this Mac, whose General is the sidebar's first item and threads its Threads section.
   */
  main: { single: boolean; threads: Router[] } | null
  channels: Router[]
  threads: { routers: Router[]; workers: RouterWorker[] }
}

/**
 * Every device with paired Macs, grouped: this Mac first, then the online Macs by name, then
 * the offline ones. A paired Mac's group opens with its own conversation, then its channels,
 * so the sidebar reaches every Mac without a device switcher. Null without paired Macs: the
 * list shows this Mac's channels alone.
 */
function useChannelGroups(): ChannelGroup[] | null {
  const fleet = useFleetMode()
  const overview = useRemoteStore((s) => s.overview)
  const local = useFleetStore((s) => s.local)
  const remote = useFleetStore((s) => s.remote)
  return useMemo(() => {
    if (!fleet || !overview || !local) return null
    const others = overview.devices
      .map((device): ChannelGroup => {
        const threads = remote[device.deviceId] ?? { routers: [], workers: [] }
        const single = remote[device.deviceId]?.singleThread ?? false
        const hidden = remote[device.deviceId]?.hideThreads ?? false
        const own = hidden
          ? []
          : threads.routers
              .filter((r) => r.itemCount > 0 && !r.archivedAt && isOwnThread(r, single))
              .sort(byRecent)
        return {
          owner: device.deviceId,
          key: device.deviceId,
          name: device.name,
          status: device.status,
          main: { single, threads: own },
          // An older Mac that lists only threads has no channels.
          channels: single ? channelsOf(threads.routers) : [],
          threads
        }
      })
      .sort(
        (a, b) =>
          Number(a.status === 'offline') - Number(b.status === 'offline') ||
          a.name.localeCompare(b.name) ||
          a.key.localeCompare(b.key)
      )
    if (!others.length) return null
    const mine: ChannelGroup = {
      owner: null,
      key: overview.deviceId,
      name: overview.deviceName,
      status: 'online',
      main: null,
      channels: channelsOf(local.routers),
      threads: local
    }
    return [mine, ...others]
  }, [fleet, overview, local, remote])
}

/** Opens a channel or thread on its own device, switching the window there first. */
async function openChannel(owner: string | null, channelId: string): Promise<void> {
  if (viewingDevice() !== owner) await useAppStore.getState().viewDevice(owner)
  useAppStore.getState().showThread(channelId)
}

function ChannelRow({
  channel,
  owner,
  state,
  disabled = false
}: {
  channel: Router
  owner: string | null
  state: FleetThreadState
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const current = useAppStore((s) => s.view === 'chat' && s.threadId === channel.id)
  const shown = useViewingStore((s) => s.deviceId === owner)
  const name = channel.channel?.name ?? ''
  return (
    <button
      type="button"
      className="router-thread router-channel"
      aria-current={(current && shown) || undefined}
      aria-label={state ? t(`thread.state.${state}`, { title: `#${name}` }) : `#${name}`}
      disabled={disabled}
      onClick={() => void openChannel(owner, channel.id)}
    >
      <HashIcon size={15} />
      <span>{name}</span>
      {state ? <i className={state} aria-hidden /> : null}
    </button>
  )
}

/** A paired Mac's General, first in its group: it switches the window to that Mac. */
function DeviceMainRow({ group, disabled }: { group: ChannelGroup; disabled: boolean }) {
  const { t } = useTranslation()
  const shown = useViewingStore((s) => s.deviceId === group.owner)
  const onGeneral = useAppStore((s) => s.view === 'chat' && s.threadId === null && !s.drafting)
  const state = useMemo(() => conversationState(group.threads), [group.threads])
  const name = t('singleThread.conversation')
  return (
    <button
      type="button"
      className="router-thread router-channel"
      aria-current={(onGeneral && shown) || undefined}
      aria-label={state ? t(`thread.state.${state}`, { title: name }) : name}
      disabled={disabled}
      onClick={() => {
        if (viewingDevice() !== group.owner) void useAppStore.getState().viewDevice(group.owner)
        else useAppStore.getState().showGeneral()
      }}
    >
      <HashtagIcon size={15} />
      <span>{name}</span>
      {state ? <i className={state} aria-hidden /> : null}
    </button>
  )
}

/** How many of a paired Mac's threads its group lists before a More row. */
const DEVICE_THREADS = 5

/**
 * A paired Mac's own threads, under its channels: the latest few, and a row that lists the
 * rest. Each opens on that Mac.
 */
function DeviceThreadRows({ group, disabled }: { group: ChannelGroup; disabled: boolean }) {
  const { t } = useTranslation()
  const untitled = useThreadTitle()
  const [expanded, setExpanded] = useState(false)
  const shown = useViewingStore((s) => s.deviceId === group.owner)
  const currentId = useAppStore((s) => (s.view === 'chat' ? s.threadId : null))
  const threads = group.main?.threads ?? []
  const listed = expanded ? threads : threads.slice(0, DEVICE_THREADS)
  return (
    <>
      {listed.map((thread) => {
        const title = threadTitle(thread, untitled)
        const state = threadState(thread, group.threads.workers)
        return (
          <button
            key={thread.id}
            type="button"
            className="router-thread router-device-thread"
            aria-current={(shown && currentId === thread.id) || undefined}
            aria-label={state ? t(`thread.state.${state}`, { title }) : title}
            disabled={disabled}
            onClick={() => void openChannel(group.owner, thread.id)}
          >
            <span>{title}</span>
            {state ? <i className={state} aria-hidden /> : null}
          </button>
        )
      })}
      {threads.length > DEVICE_THREADS ? (
        <button
          type="button"
          className="router-thread router-device-thread router-device-threads-more"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          <span>
            {expanded
              ? t('thread.fewer')
              : t('thread.more', { count: threads.length - DEVICE_THREADS })}
          </span>
        </button>
      ) : null}
    </>
  )
}

/** The shown device's channels, read from the router store, for a window without paired Macs. */
function LocalChannels({ creating, onCreated }: { creating: boolean; onCreated: () => void }) {
  const channels = useChannels()
  const routers = useRouterStore((s) => s.routers)
  const workers = useRouterStore((s) => s.workers)
  const threads = useMemo(() => ({ routers, workers }), [routers, workers])
  if (!channels.length && !creating) return null
  return (
    <div className="router-sidebar-list">
      {channels.map((channel) => (
        <ChannelRow
          key={channel.id}
          channel={channel}
          owner={viewingDevice()}
          state={channelState(channel, threads)}
        />
      ))}
      {creating ? <NewChannelRow owner={viewingDevice()} onClose={onCreated} /> : null}
    </div>
  )
}

/**
 * The channels in the left sidebar, with the button that adds one on this Mac. With paired
 * Macs every device's channels show, each device in a group that folds, with that Mac's
 * General first and its threads last; each opens on its own device and runs there.
 */
export function ChannelsPane() {
  const { t } = useTranslation()
  const groups = useChannelGroups()
  // The device a new channel is being named for: null is this Mac; undefined is none.
  const [creating, setCreating] = useState<string | null | undefined>(undefined)
  return (
    <section className="router-right-pane router-channels" aria-label={t('channels.title')}>
      <header>
        <h2>{t('channels.title')}</h2>
        <IconButton
          size="sm"
          label={t('channels.new')}
          tooltip={t('channels.new')}
          tooltipSide="bottom"
          icon={<PlusIcon size={16} />}
          onClick={() => setCreating(null)}
        />
      </header>
      {groups ? (
        groups.map((group) => (
          <ChannelGroupList
            key={group.key}
            group={group}
            creating={creating === group.owner}
            onCreate={() => setCreating(group.owner)}
            onCreated={() => setCreating(undefined)}
          />
        ))
      ) : (
        <LocalChannels creating={creating !== undefined} onCreated={() => setCreating(undefined)} />
      )}
    </section>
  )
}

/** One device's channels under a heading that folds them; a folded group shows its state. */
function ChannelGroupList({
  group,
  creating,
  onCreate,
  onCreated
}: {
  group: ChannelGroup
  creating: boolean
  onCreate: () => void
  onCreated: () => void
}) {
  const { t } = useTranslation()
  const offline = group.status === 'offline'
  const stored = useAppStore((s) => s.settings.layout.channelGroups[group.key])
  // A group the user never folded is open while its device is online.
  const folded = !creating && (stored ?? offline)
  const states = useMemo(
    () => group.channels.map((channel) => channelState(channel, group.threads)),
    [group.channels, group.threads]
  )
  const mainState = useMemo(
    () => (group.main?.single ? conversationState(group.threads) : null),
    [group.main, group.threads]
  )
  const threadStates = useMemo(
    () => (group.main?.threads ?? []).map((r) => threadState(r, group.threads.workers)),
    [group.main, group.threads]
  )
  const state = busiest([mainState, ...states, ...threadStates])
  const listId = useId()
  return (
    <div className="router-channel-group">
      <div className="router-channel-group-head">
        <button
          type="button"
          className="router-channel-group-toggle"
          aria-expanded={!folded}
          aria-controls={listId}
          aria-label={t(folded ? 'channels.unfold' : 'channels.fold', { name: group.name })}
          onClick={() => useAppStore.getState().setChannelGroupFolded(group.key, !folded)}
        >
          {folded ? <ChevronRightIcon size={13} /> : <ChevronDownIcon size={13} />}
          <span>{group.name}</span>
          {offline ? <small>{t('remote.status.offline')}</small> : null}
          {folded && state ? (
            <i className={state} role="img" aria-label={t(`remote.switcher.${state}`)} />
          ) : null}
        </button>
        {offline || (group.main && !group.main.single) ? null : (
          <IconButton
            size="sm"
            className="router-channel-group-new"
            label={t('channels.newOn', { name: group.name })}
            tooltip={t('channels.newOn', { name: group.name })}
            tooltipSide="bottom"
            icon={<PlusIcon size={14} />}
            onClick={onCreate}
          />
        )}
      </div>
      {folded ? null : (
        <div id={listId} className="router-sidebar-list">
          {group.main?.single ? <DeviceMainRow group={group} disabled={offline} /> : null}
          {group.channels.map((channel, index) => (
            <ChannelRow
              key={channel.id}
              channel={channel}
              owner={group.owner}
              state={states[index] ?? null}
              disabled={offline}
            />
          ))}
          {creating ? <NewChannelRow owner={group.owner} onClose={onCreated} /> : null}
          {group.main ? <DeviceThreadRows group={group} disabled={offline} /> : null}
        </div>
      )}
    </div>
  )
}

/**
 * A new channel's row: the name is typed in place. Enter or leaving the field creates
 * the channel on its device and opens it; an empty name or Escape drops the row.
 */
function NewChannelRow({ owner, onClose }: { owner: string | null; onClose: () => void }) {
  const { t } = useTranslation()
  const createChannel = useRouterStore((s) => s.createChannel)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  // Enter and the blur that follows it must not create the channel twice.
  const done = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  async function finish(save: boolean) {
    if (done.current) return
    done.current = true
    const value = name.trim()
    if (!save || !value) return onClose()
    setBusy(true)
    const channel = await createChannel(value, t('channels.greeting'), owner)
    onClose()
    if (channel) await openChannel(owner, channel.id)
  }
  return (
    <div className="router-thread router-channel router-channel-new" aria-busy={busy || undefined}>
      <HashIcon size={15} />
      <input
        ref={input}
        spellCheck={false}
        autoComplete="off"
        aria-label={t('channels.name')}
        placeholder={t('channels.namePlaceholder')}
        maxLength={CHANNEL_NAME_LIMIT}
        value={name}
        readOnly={busy}
        onChange={(event) => setName(event.target.value)}
        onBlur={() => void finish(true)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            void finish(true)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            void finish(false)
          }
        }}
      />
    </div>
  )
}

/** The name of the paired Mac the window shows; null on this Mac. */
function useShownDeviceName(): string | null {
  const deviceId = useViewingStore((s) => s.deviceId)
  return useRemoteStore(
    (s) =>
      (deviceId ? s.overview?.devices.find((d) => d.deviceId === deviceId)?.name : null) ?? null
  )
}

/**
 * The one conversation's name in the top bar while the window shows another Mac, with that
 * Mac's name: the sidebar has no device switcher in single-thread mode to say where it is.
 */
export function ConversationHeading() {
  const { t } = useTranslation()
  const device = useShownDeviceName()
  if (!device) return null
  return (
    <div className="router-thread-heading router-channel-heading">
      <strong>
        <HashtagIcon size={16} />
        {t('singleThread.conversation')}
      </strong>
      <span className="router-channel-device">
        <LaptopIcon size={13} />
        {device}
      </span>
    </div>
  )
}

/**
 * The channel's name in the top bar, with the device it lives on when that is another Mac,
 * and a More button whose menu renames, edits the instructions, archives, or deletes it. On
 * another Mac each of these runs there.
 */
export function ChannelHeading({ channel }: { channel: Router }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const updateChannel = useRouterStore((s) => s.updateChannel)
  const archive = useRouterStore((s) => s.archive)
  const deleteChannel = useRouterStore((s) => s.deleteChannel)
  const device = useShownDeviceName()
  const name = channel.channel?.name ?? ''
  // A menu item that opens a field or dialog keeps focus there instead of on the button.
  const keepFocus = useRef(false)
  return (
    <div className="router-thread-heading router-channel-heading">
      {renaming ? (
        <ThreadTitleEditor
          thread={channel}
          onClose={() => setRenaming(false)}
          name={{
            value: name,
            limit: CHANNEL_NAME_LIMIT,
            save: (value) => updateChannel(channel.id, { name: value })
          }}
        />
      ) : (
        <strong onDoubleClick={() => setRenaming(true)}>
          <HashIcon size={16} />
          {name}
        </strong>
      )}
      {device && !renaming ? (
        <span className="router-channel-device">
          <LaptopIcon size={13} />
          {device}
        </span>
      ) : null}
      {renaming ? null : (
        <Menu modal={false}>
          <Tooltip>
            <TooltipTrigger asChild>
              <MenuTrigger asChild>
                <IconButton
                  size="sm"
                  className="router-channel-more"
                  label={t('channels.more', { name })}
                  icon={<EllipsisIcon size={16} />}
                />
              </MenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t('channels.moreTip')}</TooltipContent>
          </Tooltip>
          <MenuContent
            align="start"
            className="min-w-[184px]"
            onCloseAutoFocus={(event) => {
              if (keepFocus.current) event.preventDefault()
              keepFocus.current = false
            }}
          >
            <MenuItem
              onSelect={() => {
                keepFocus.current = true
                setRenaming(true)
              }}
            >
              {t('channels.rename')}
            </MenuItem>
            <MenuItem
              onSelect={() => {
                keepFocus.current = true
                setEditing(true)
              }}
            >
              {t('channels.instructions')}
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              onSelect={async () => {
                if (await archive(channel.id, true)) useAppStore.getState().showGeneral()
              }}
            >
              {t('channels.archive')}
            </MenuItem>
            <MenuItem
              // Deleting cannot be undone, so the item reads as a warning.
              className="text-(--owl-bad)"
              onSelect={() => void deleteChannel(channel.id)}
            >
              {t('channels.delete')}
            </MenuItem>
          </MenuContent>
        </Menu>
      )}
      {editing ? (
        <ChannelInstructionsDialog channel={channel} onClose={() => setEditing(false)} />
      ) : null}
    </div>
  )
}

/** The channel's instructions as the user edits them by hand. */
function ChannelInstructionsDialog({ channel, onClose }: { channel: Router; onClose: () => void }) {
  const { t } = useTranslation()
  const titleId = useId()
  const updateChannel = useRouterStore((s) => s.updateChannel)
  const [text, setText] = useState(channel.channel?.instructions ?? '')
  const [busy, setBusy] = useState(false)
  const close = () => {
    if (!busy) onClose()
  }
  async function submit() {
    if (busy) return
    setBusy(true)
    const saved = await updateChannel(channel.id, { instructions: text.trim() })
    setBusy(false)
    if (saved) onClose()
  }
  return (
    <Dialog
      className="router-new-project router-channel-dialog"
      aria-labelledby={titleId}
      onClose={close}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <h2 id={titleId}>{t('channels.instructionsOf', { name: channel.channel?.name ?? '' })}</h2>
        <textarea
          className="router-channel-textarea"
          autoFocus
          aria-label={t('channels.instructions')}
          placeholder={t('channels.instructionsPlaceholder')}
          maxLength={CHANNEL_INSTRUCTIONS_LIMIT}
          rows={12}
          value={text}
          disabled={busy}
          onChange={(event) => setText(event.target.value)}
        />
        <footer>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={close}>
            {t('channels.cancel')}
          </Button>
          <Button type="submit" size="sm" pending={busy}>
            {t(busy ? 'channels.saving' : 'channels.save')}
          </Button>
        </footer>
      </form>
    </Dialog>
  )
}
