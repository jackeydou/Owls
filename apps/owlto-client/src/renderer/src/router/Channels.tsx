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
import { useViewingRemote } from '../remote/viewing'
import { type DeviceChannel, useAllChannels } from './all-channels'
import { useRouterStore } from './store'
import { ThreadTitleEditor } from './ThreadTitleEditor'
import './channels.css'

/** The channel the window shows, or null for the main conversation. */
export function useCurrentChannel(): Router | null {
  const threadId = useAppStore((s) => s.threadId)
  return useRouterStore((s) => s.routers.find((r) => r.id === threadId && r.channel) ?? null)
}

/** A channel row shows its busiest thread: waiting on the user first, then running. */
function channelState(entry: DeviceChannel): FleetThreadState {
  const states = entry.routers
    .filter((r) => r.id === entry.channel.id || r.channelId === entry.channel.id)
    .map((r) => threadState(r, entry.workers))
  return states.includes('wait') ? 'wait' : states.includes('run') ? 'run' : null
}

/** Opens a channel on its device, switching the window there first. */
async function openChannel(entry: DeviceChannel) {
  const { viewDevice } = useAppStore.getState()
  if (!entry.viewed) await viewDevice(entry.owner)
  useAppStore.getState().showThread(entry.channel.id)
}

/** Another device's owl on its channel's row, named on hover. */
function ChannelDevice({ entry }: { entry: DeviceChannel }) {
  const { t } = useTranslation()
  const assistant = useAssistant(entry.owner)
  const name = entry.online
    ? assistant.deviceName
    : t('channels.deviceOffline', { device: assistant.deviceName })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="router-channel-device" data-offline={!entry.online || undefined}>
          <AssistantAvatar assistant={assistant} size={14} />
        </span>
      </TooltipTrigger>
      <TooltipContent side="right">{name}</TooltipContent>
    </Tooltip>
  )
}

function ChannelRow({ entry }: { entry: DeviceChannel }) {
  const { t } = useTranslation()
  const { channel } = entry
  const current = useAppStore((s) => entry.viewed && s.view === 'chat' && s.threadId === channel.id)
  const deviceName = useAssistant(entry.owner).deviceName
  const state = useMemo(() => channelState(entry), [entry])
  const name = channel.channel?.name ?? ''
  const title = entry.viewed
    ? `#${name}`
    : t(entry.online ? 'channels.onDevice' : 'channels.onOfflineDevice', {
        name,
        device: deviceName
      })
  return (
    <button
      type="button"
      className="router-thread router-channel"
      aria-current={current || undefined}
      aria-label={state ? t(`thread.state.${state}`, { title }) : title}
      // The window can only switch to a device that is connected, as in the device switcher.
      disabled={!entry.online}
      onClick={() => void openChannel(entry)}
    >
      <HashIcon size={15} />
      <span>{name}</span>
      {entry.viewed ? null : <ChannelDevice entry={entry} />}
      {state ? <i className={state} aria-hidden /> : null}
    </button>
  )
}

/**
 * Single-thread mode's channels in the left sidebar, with the button that adds one. With
 * paired devices it lists every device's channels, another device's marked with its owl.
 * Channels are made and edited on their own Mac, so another Mac's are only opened from here.
 */
export function ChannelsPane() {
  const { t } = useTranslation()
  const channels = useAllChannels()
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
          {channels.map((entry) => (
            <ChannelRow key={`${entry.owner ?? 'local'}:${entry.channel.id}`} entry={entry} />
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
