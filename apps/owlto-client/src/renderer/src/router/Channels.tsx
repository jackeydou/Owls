import type { Router } from '@owlto/sdk/shared/app'
import { CHANNEL_INSTRUCTIONS_LIMIT, CHANNEL_NAME_LIMIT } from '@owlto/sdk/shared/router'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import { EllipsisIcon, HashIcon, PlusIcon } from '@renderer/components/ui/icons'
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
import { AssistantAvatar, useAssistant } from '../remote/assistant'
import { type FleetThreadState, threadState } from '../remote/fleet'
import { useViewingRemote, viewingDevice } from '../remote/viewing'
import type { DeviceChannel } from './all-channels'
import {
  copyChannel,
  type SharedChannel,
  updateOtherCopies,
  useOtherCopies,
  useSharedChannels
} from './shared-channels'
import { useRouterStore } from './store'
import { ThreadTitleEditor } from './ThreadTitleEditor'
import './channels.css'

/** The channel the window shows, or null for the main conversation. */
export function useCurrentChannel(): Router | null {
  const threadId = useAppStore((s) => s.threadId)
  return useRouterStore((s) => s.routers.find((r) => r.id === threadId && r.channel) ?? null)
}

/** A channel row shows its busiest thread on any device: waiting on the user, then running. */
function channelState(shared: SharedChannel): FleetThreadState {
  const states = shared.copies.flatMap((copy) =>
    copy.routers
      .filter((r) => r.id === copy.channel.id || r.channelId === copy.channel.id)
      .map((r) => threadState(r, copy.workers))
  )
  return states.includes('wait') ? 'wait' : states.includes('run') ? 'run' : null
}

/**
 * Opens a channel on the device the window shows, where its messages run by default. A
 * device without a copy of the channel gets one first, made from another device's copy.
 */
async function openChannel(shared: SharedChannel, greeting: string) {
  const own = shared.copies.find((copy) => copy.viewed)
  const source = shared.copies[0]?.channel
  const id = own
    ? own.channel.id
    : source
      ? (await copyChannel(viewingDevice(), source, greeting)).id
      : null
  if (id) useAppStore.getState().showThread(id)
}

/** Another device's owl on a channel's row, named on hover; dimmed while it is offline. */
function ChannelDevice({ copy }: { copy: DeviceChannel }) {
  const { t } = useTranslation()
  const assistant = useAssistant(copy.owner)
  const name = copy.online
    ? assistant.deviceName
    : t('channels.deviceOffline', { device: assistant.deviceName })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="router-channel-device" data-offline={!copy.online || undefined}>
          <AssistantAvatar assistant={assistant} size={14} label={name} />
        </span>
      </TooltipTrigger>
      <TooltipContent side="right">{name}</TooltipContent>
    </Tooltip>
  )
}

function ChannelRow({ shared }: { shared: SharedChannel }) {
  const { t } = useTranslation()
  const own = shared.copies.find((copy) => copy.viewed)
  const others = shared.copies.filter((copy) => !copy.viewed)
  const current = useAppStore(
    (s) => Boolean(own) && s.view === 'chat' && s.threadId === own?.channel.id
  )
  const [opening, setOpening] = useState(false)
  const state = useMemo(() => channelState(shared), [shared])
  const title = `#${shared.name}`
  return (
    <button
      type="button"
      className="router-thread router-channel"
      aria-current={current || undefined}
      aria-busy={opening || undefined}
      aria-label={state ? t(`thread.state.${state}`, { title }) : title}
      disabled={opening}
      onClick={() => {
        setOpening(true)
        void openChannel(shared, t('channels.greeting')).finally(() => setOpening(false))
      }}
    >
      <HashIcon size={15} />
      <span>{shared.name}</span>
      {others.map((copy) => (
        <ChannelDevice key={copy.owner ?? 'local'} copy={copy} />
      ))}
      {state ? <i className={state} aria-hidden /> : null}
    </button>
  )
}

/**
 * Single-thread mode's channels in the left sidebar, with the button that adds one. With
 * paired devices, every device's channels of one name are one row, with the owls of the
 * other devices that have it; opening it opens this device's copy.
 */
export function ChannelsPane() {
  const { t } = useTranslation()
  const channels = useSharedChannels()
  const remote = useViewingRemote()
  const [creating, setCreating] = useState(false)
  return (
    <section className="router-right-pane router-channels" aria-label={t('channels.title')}>
      <header>
        <h2>{t('channels.title')}</h2>
        {remote ? null : (
          <IconButton
            size="sm"
            label={t('channels.new')}
            tooltip={t('channels.new')}
            tooltipSide="bottom"
            icon={<PlusIcon size={16} />}
            onClick={() => setCreating(true)}
          />
        )}
      </header>
      {channels.length || creating ? (
        <div className="router-sidebar-list">
          {channels.map((shared) => (
            <ChannelRow key={shared.key} shared={shared} />
          ))}
          {creating ? <NewChannelRow onClose={() => setCreating(false)} /> : null}
        </div>
      ) : null}
    </section>
  )
}

/**
 * A new channel's row: the name is typed in place. Enter or leaving the field creates
 * the channel and opens it; an empty name or Escape drops the row.
 */
function NewChannelRow({ onClose }: { onClose: () => void }) {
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
    const channel = await createChannel(value, t('channels.greeting'))
    onClose()
    if (channel) useAppStore.getState().showThread(channel.id)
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

/**
 * The channel's name in the top bar, with a More button whose menu renames, edits the
 * instructions, archives, or deletes it.
 */
export function ChannelHeading({ channel }: { channel: Router }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const updateChannel = useRouterStore((s) => s.updateChannel)
  const archive = useRouterStore((s) => s.archive)
  const deleteThread = useRouterStore((s) => s.deleteThread)
  // Another Mac's channel is renamed and set up on that Mac.
  const remote = useViewingRemote()
  // The other devices' copies follow a rename.
  const others = useOtherCopies(channel)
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
            save: async (value) => {
              const saved = await updateChannel(channel.id, { name: value })
              if (saved) void updateOtherCopies(others, { name: value })
              return saved
            }
          }}
        />
      ) : (
        <strong onDoubleClick={remote ? undefined : () => setRenaming(true)}>
          <HashIcon size={16} />
          {name}
        </strong>
      )}
      {renaming || remote ? null : (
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
                if (await archive(channel.id, true)) useAppStore.getState().newThread()
              }}
            >
              {t('channels.archive')}
            </MenuItem>
            <MenuItem
              // Deleting cannot be undone, so the item reads as a warning.
              className="text-(--owl-bad)"
              onSelect={() => void deleteThread(channel.id)}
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
  // The other devices' copies get the same instructions.
  const others = useOtherCopies(channel)
  const [text, setText] = useState(channel.channel?.instructions ?? '')
  const [busy, setBusy] = useState(false)
  const close = () => {
    if (!busy) onClose()
  }
  async function submit() {
    if (busy) return
    setBusy(true)
    const saved = await updateChannel(channel.id, { instructions: text.trim() })
    if (saved) await updateOtherCopies(others, { instructions: text.trim() })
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
