import type { Router } from '@owlto/sdk/shared/app'
import { channelsOf } from '@owlto/sdk/shared/conversation'
import { CHANNEL_INSTRUCTIONS_LIMIT, CHANNEL_NAME_LIMIT } from '@owlto/sdk/shared/router'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import { HashIcon, PlusIcon, ScrollTextIcon } from '@renderer/components/ui/icons'
import { useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { type FleetThreadState, threadState } from '../remote/fleet'
import { useRouterStore } from './store'
import './channels.css'

/** This Mac's channels, in the order they were created. */
export function useChannels(): Router[] {
  const routers = useRouterStore((s) => s.routers)
  return useMemo(() => channelsOf(routers), [routers])
}

/** The channel the window shows, or null for the main conversation. */
export function useCurrentChannel(): Router | null {
  const threadId = useAppStore((s) => s.threadId)
  return useRouterStore((s) => s.routers.find((r) => r.id === threadId && r.channel) ?? null)
}

/** A channel row shows its busiest thread: waiting on the user first, then running. */
function useChannelState(channel: Router): FleetThreadState {
  const routers = useRouterStore((s) => s.routers)
  const workers = useRouterStore((s) => s.workers)
  return useMemo(() => {
    const states = routers
      .filter((r) => r.id === channel.id || r.channelId === channel.id)
      .map((r) => threadState(r, workers))
    return states.includes('wait') ? 'wait' : states.includes('run') ? 'run' : null
  }, [routers, workers, channel.id])
}

function ChannelRow({ channel }: { channel: Router }) {
  const { t } = useTranslation()
  const current = useAppStore((s) => s.view === 'chat' && s.threadId === channel.id)
  const state = useChannelState(channel)
  const name = channel.channel?.name ?? ''
  return (
    <button
      type="button"
      className="router-thread router-channel"
      aria-current={current || undefined}
      aria-label={state ? t(`thread.state.${state}`, { title: `#${name}` }) : `#${name}`}
      onClick={() => useAppStore.getState().showThread(channel.id)}
    >
      <HashIcon size={15} />
      <span>{name}</span>
      {state ? <i className={state} aria-hidden /> : null}
    </button>
  )
}

/** Single-thread mode's channels in the left sidebar, with the button that adds one. */
export function ChannelsPane() {
  const { t } = useTranslation()
  const channels = useChannels()
  const [creating, setCreating] = useState(false)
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
          onClick={() => setCreating(true)}
        />
      </header>
      {channels.length ? (
        <div className="router-sidebar-list">
          {channels.map((channel) => (
            <ChannelRow key={channel.id} channel={channel} />
          ))}
        </div>
      ) : null}
      {creating ? <NewChannelDialog onClose={() => setCreating(false)} /> : null}
    </section>
  )
}

/** Names a new channel; once made, the window opens it and its Router asks what it is for. */
function NewChannelDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const titleId = useId()
  const createChannel = useRouterStore((s) => s.createChannel)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const valid = name.trim().length > 0
  const close = () => {
    if (!busy) onClose()
  }
  async function submit() {
    if (!valid || busy) return
    setBusy(true)
    const channel = await createChannel(name.trim(), i18n.language)
    setBusy(false)
    if (!channel) return
    useAppStore.getState().showThread(channel.id)
    onClose()
  }
  return (
    <Dialog className="router-new-project" aria-labelledby={titleId} onClose={close}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <h2 id={titleId}>{t('channels.new')}</h2>
        <div className="router-channel-name">
          <HashIcon size={16} />
          <input
            className="router-input"
            autoFocus
            spellCheck={false}
            autoComplete="off"
            aria-label={t('channels.name')}
            placeholder={t('channels.namePlaceholder')}
            maxLength={CHANNEL_NAME_LIMIT}
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <footer>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={close}>
            {t('channels.cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={!valid} pending={busy}>
            {t(busy ? 'channels.creating' : 'channels.create')}
          </Button>
        </footer>
      </form>
    </Dialog>
  )
}

/** The channel's name in the top bar, with the button that opens its instructions. */
export function ChannelHeading({ channel }: { channel: Router }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const name = channel.channel?.name ?? ''
  const unset = channel.channel?.instructions === null
  return (
    <>
      <div className="router-thread-heading router-channel-heading">
        <strong>
          <HashIcon size={16} />
          {name}
        </strong>
      </div>
      <Button
        size="sm"
        variant="ghost"
        className="router-channel-instructions-button"
        aria-haspopup="dialog"
        onClick={() => setEditing(true)}
      >
        <ScrollTextIcon size={15} aria-hidden />
        {t('channels.instructions')}
        {unset ? (
          <span className="router-channel-unset">{t('channels.instructionsUnset')}</span>
        ) : null}
      </Button>
      {editing ? (
        <ChannelInstructionsDialog channel={channel} onClose={() => setEditing(false)} />
      ) : null}
    </>
  )
}

/** The channel's name and instructions as the user edits them by hand. */
function ChannelInstructionsDialog({ channel, onClose }: { channel: Router; onClose: () => void }) {
  const { t } = useTranslation()
  const titleId = useId()
  const updateChannel = useRouterStore((s) => s.updateChannel)
  const [name, setName] = useState(channel.channel?.name ?? '')
  const [text, setText] = useState(channel.channel?.instructions ?? '')
  const [busy, setBusy] = useState(false)
  const close = () => {
    if (!busy) onClose()
  }
  async function submit() {
    if (!name.trim() || busy) return
    setBusy(true)
    const saved = await updateChannel(channel.id, { name: name.trim(), instructions: text.trim() })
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
        <div className="router-channel-name">
          <HashIcon size={16} />
          <input
            className="router-input"
            spellCheck={false}
            autoComplete="off"
            aria-label={t('channels.name')}
            maxLength={CHANNEL_NAME_LIMIT}
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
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
          <Button type="submit" size="sm" disabled={!name.trim()} pending={busy}>
            {t(busy ? 'channels.saving' : 'channels.save')}
          </Button>
        </footer>
      </form>
    </Dialog>
  )
}
