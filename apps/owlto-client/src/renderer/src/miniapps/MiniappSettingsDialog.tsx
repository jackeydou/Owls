import { type AgentProvider, providerSchema } from '@owlto/sdk/shared/agents'
import { dreamingProvider } from '@owlto/sdk/shared/memory'
import type {
  MiniappAiCall,
  MiniappAppSettings,
  MiniappCapability,
  MiniappDetail
} from '@owlto/sdk/shared/miniapps'
import { agentConnection, isAgentReady, useAppStore } from '@renderer/app/store'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import { FileExportIcon, TrashIcon, XIcon } from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { ShortcutRecorder } from '@renderer/components/ui/shortcut-recorder'
import { Switch } from '@renderer/components/ui/switch'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PermissionsSection } from './MiniappPermissions'
import { SettingsGroup, SettingsLine } from './MiniappSettingsRows'
import './miniapp-settings.css'

const PER_MINUTE = [5, 10, 20, 50, 100]
const PER_DAY = [50, 100, 200, 500, 1000, 5000]

type Loaded =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; detail: MiniappDetail }

/**
 * One mini app's settings, opened from the sidebar's list: its global hotkey, what it may do
 * without asking, which agent and model answer its AI calls and how many it may make, which of
 * its declared hosts it may reach, and its recent calls. Like Settings, each change saves as it
 * is made.
 */
export function MiniappSettingsDialog({ appId, onClose }: { appId: string; onClose: () => void }) {
  const { t } = useTranslation()
  const titleId = useId()
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' })
  const [draft, setDraft] = useState<MiniappAppSettings | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  // Saves run one at a time, so a quick second change cannot land before the first.
  const saving = useRef<Promise<unknown>>(Promise.resolve())

  useEffect(() => {
    let live = true
    void window.owlto.miniapps.detail(appId).then((reply) => {
      if (!live) return
      if (reply.ok) {
        setLoaded({ kind: 'ready', detail: reply.value })
        setDraft(reply.value.settings)
      } else setLoaded({ kind: 'error', message: reply.error.message })
    })
    return () => {
      live = false
    }
  }, [appId])

  const detail = loaded.kind === 'ready' ? loaded.detail : null

  const change = (next: Partial<MiniappAppSettings>) => {
    if (!draft) return
    const settings = { ...draft, ...next }
    setDraft(settings)
    setSaveError(null)
    saving.current = saving.current.then(async () => {
      const reply = await window.owlto.miniapps.saveSettings({ appId, ...settings })
      if (reply.ok) {
        setLoaded({ kind: 'ready', detail: reply.value })
        return
      }
      // The controls go back to what is saved, with the reason under them.
      setSaveError(reply.error.message || t('miniapps.settings.saveFailed'))
      setDraft((current) => (current === settings && detail ? detail.settings : current))
    })
  }
  const grant = async (capability: MiniappCapability, allowed: boolean) => {
    setSaveError(null)
    const reply = await window.owlto.miniapps.setGrant({ appId, capability, allowed })
    if (reply.ok) setLoaded({ kind: 'ready', detail: reply.value })
    else setSaveError(reply.error.message || t('miniapps.settings.saveFailed'))
  }
  const remove = async () => {
    setDeleteError(null)
    const reply = await window.owlto.miniapps.remove(appId)
    if (!reply.ok) {
      setDeleteError(reply.error.message || t('miniapps.settings.deleteFailed'))
      throw new Error(reply.error.message)
    }
    // The app leaving the list is the result; the dialog has nothing left to show.
    onClose()
    return 'quiet'
  }

  return (
    <Dialog
      onClose={onClose}
      aria-labelledby={titleId}
      className="miniapp-settings miniapp-app-settings"
    >
      <header className="miniapp-settings-head">
        <h2 id={titleId}>
          {detail
            ? t('miniapps.settings.title', { name: detail.name })
            : t('miniapps.settings.titleLoading')}
        </h2>
        <IconButton
          icon={<XIcon size={16} />}
          label={t('miniapps.settings.close')}
          onClick={onClose}
        />
      </header>
      {loaded.kind === 'loading' ? (
        <p className="miniapp-settings-note">{t('miniapps.settings.loading')}</p>
      ) : loaded.kind === 'error' ? (
        <p className="miniapp-settings-problem" role="alert">
          {loaded.message || t('miniapps.settings.loadFailed')}
        </p>
      ) : detail && draft ? (
        <>
          <div className="miniapp-settings-body">
            {detail.manifestProblem ? (
              <p className="miniapp-settings-problem" role="alert">
                {t('miniapps.settings.manifestProblem', { problem: detail.manifestProblem })}
              </p>
            ) : null}
            {saveError ? (
              <p className="miniapp-settings-problem" role="alert">
                {saveError}
              </p>
            ) : null}
            <OpenSection detail={detail} draft={draft} onChange={(hotkey) => change({ hotkey })} />
            <PermissionsSection detail={detail} onGrant={grant} />
            <AiSection detail={detail} draft={draft} onChange={change} />
            <NetworkSection detail={detail} draft={draft} onChange={(hosts) => change({ hosts })} />
            <ShareSection appId={appId} />
            <CallLog detail={detail} />
          </div>
          <footer className="miniapp-settings-foot">
            {confirmingDelete ? (
              <>
                <div className="miniapp-settings-confirm">
                  <strong>
                    {t('miniapps.settings.deleteConfirmTitle', { name: detail.name })}
                  </strong>
                  <span
                    className="miniapp-settings-confirm-body"
                    role={deleteError ? 'alert' : undefined}
                  >
                    {deleteError ?? t('miniapps.settings.deleteConfirmBody')}
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setConfirmingDelete(false)
                    setDeleteError(null)
                  }}
                >
                  {t('miniapps.settings.deleteKeep')}
                </Button>
                <ActionButton
                  variant="destructive"
                  size="sm"
                  icon={<TrashIcon size={14} />}
                  onAction={remove}
                >
                  {t('miniapps.settings.deleteConfirm')}
                </ActionButton>
              </>
            ) : (
              <Button variant="danger" size="sm" onClick={() => setConfirmingDelete(true)}>
                <TrashIcon size={14} />
                {t('miniapps.settings.delete')}
              </Button>
            )}
          </footer>
        </>
      ) : null}
    </Dialog>
  )
}

function OpenSection({
  detail,
  draft,
  onChange
}: {
  detail: MiniappDetail
  draft: MiniappAppSettings
  onChange: (hotkey: string | null) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  // The status is for the saved hotkey; an unsaved one has not been tried yet.
  const taken = detail.hotkeyStatus === 'taken' && draft.hotkey === detail.settings.hotkey
  return (
    <SettingsGroup title={t('miniapps.settings.opening')}>
      <div className="miniapp-settings-row">
        <span id={`${id}-hotkey`}>{t('miniapps.settings.hotkey')}</span>
        <ShortcutRecorder
          id={`${id}-recorder`}
          aria-labelledby={`${id}-hotkey`}
          value={draft.hotkey}
          onChange={onChange}
        />
      </div>
      {taken ? <SettingsLine label={t('miniapps.settings.hotkeyTaken')} tone="problem" /> : null}
    </SettingsGroup>
  )
}

function AiSection({
  detail,
  draft,
  onChange
}: {
  detail: MiniappDetail
  draft: MiniappAppSettings
  onChange: (next: Partial<MiniappAppSettings>) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const settings = useAppStore((s) => s.settings)
  const codex = useAppStore((s) => s.connection)
  const claude = useAppStore((s) => s.claude)
  const cursor = useAppStore((s) => s.cursor)
  const antigravity = useAppStore((s) => s.antigravity)
  if (!(detail.manifest?.permissions.includes('ai') ?? false)) return null
  const state = { settings, connection: codex, claude, cursor, antigravity }
  const appsDefault = dreamingProvider(settings.miniapps.aiProvider, settings.router.engine)
  const provider = draft.aiProvider
  const connection = provider ? agentConnection(state, provider) : null
  const suggested = detail.manifest?.suggested ?? null
  // The app's suggestion is marked in the choices themselves.
  const mark = (label: string, isSuggested: boolean) =>
    isSuggested ? t('miniapps.settings.suggestedOption', { name: label }) : label
  const agentLabel = (agent: AgentProvider) =>
    mark(
      isAgentReady(agentConnection(state, agent))
        ? t(`agent.${agent}`)
        : t('miniapps.settings.agentOffline', { agent: t(`agent.${agent}`) }),
      suggested?.agent === agent
    )
  const suggestedModel = suggested && suggested.agent === provider ? suggested.model : null
  return (
    <SettingsGroup title={t('miniapps.settings.ai')}>
      <SettingsLine label={t('miniapps.settings.agent')} htmlFor={`${id}-agent`}>
        <Select
          id={`${id}-agent`}
          value={provider ?? ''}
          onChange={(event) => {
            const next = event.target.value ? providerSchema.parse(event.target.value) : null
            // Picking the suggested agent takes its suggested model too.
            const model = next && suggested?.agent === next ? suggested.model : null
            onChange({ aiProvider: next, aiModel: model })
          }}
        >
          <option value="">
            {t('miniapps.settings.agentDefault', { agent: t(`agent.${appsDefault}`) })}
          </option>
          {providerSchema.options.map((option) => (
            <option value={option} key={option}>
              {agentLabel(option)}
            </option>
          ))}
        </Select>
      </SettingsLine>
      {provider && connection ? (
        <SettingsLine label={t('miniapps.settings.model')} htmlFor={`${id}-model`}>
          <Select
            id={`${id}-model`}
            value={draft.aiModel ?? ''}
            onChange={(event) => onChange({ aiModel: event.target.value || null })}
          >
            <option value="">{t('miniapps.settings.modelDefault')}</option>
            {/* A saved model the agent no longer lists still shows, so it stays chosen. */}
            {draft.aiModel && !connection.models.some((m) => m.id === draft.aiModel) ? (
              <option value={draft.aiModel}>{draft.aiModel}</option>
            ) : null}
            {connection.models.map((m) => (
              <option value={m.id} key={m.id}>
                {mark(m.name, m.id === suggestedModel)}
              </option>
            ))}
          </Select>
        </SettingsLine>
      ) : null}
      <SettingsLine label={t('miniapps.settings.perMinute')} htmlFor={`${id}-minute`}>
        <Select
          id={`${id}-minute`}
          value={String(draft.perMinute)}
          onChange={(event) => onChange({ perMinute: Number(event.target.value) })}
        >
          {withValue(PER_MINUTE, draft.perMinute).map((n) => (
            <option value={n} key={n}>
              {t('miniapps.settings.perMinuteValue', { count: n })}
            </option>
          ))}
        </Select>
      </SettingsLine>
      <SettingsLine label={t('miniapps.settings.perDay')} htmlFor={`${id}-day`}>
        <Select
          id={`${id}-day`}
          value={String(draft.perDay)}
          onChange={(event) => onChange({ perDay: Number(event.target.value) })}
        >
          {withValue(PER_DAY, draft.perDay).map((n) => (
            <option value={n} key={n}>
              {t('miniapps.settings.perDayValue', { count: n })}
            </option>
          ))}
        </Select>
      </SettingsLine>
    </SettingsGroup>
  )
}

function NetworkSection({
  detail,
  draft,
  onChange
}: {
  detail: MiniappDetail
  draft: MiniappAppSettings
  onChange: (hosts: string[]) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const hosts = detail.manifest?.hosts ?? []
  if (hosts.length === 0) return null
  return (
    <SettingsGroup title={t('miniapps.settings.network')}>
      {hosts.map((host, index) => (
        <SettingsLine key={host} label={<code>{host}</code>} htmlFor={`${id}-${index}`}>
          <Switch
            id={`${id}-${index}`}
            checked={draft.hosts.includes(host)}
            onCheckedChange={(next) =>
              onChange(next ? [...draft.hosts, host].sort() : draft.hosts.filter((h) => h !== host))
            }
          />
        </SettingsLine>
      ))}
    </SettingsGroup>
  )
}

/** Exports the app's source as a signed file to send to someone; the result shows below. */
function ShareSection({ appId }: { appId: string }) {
  const { t } = useTranslation()
  const [status, setStatus] = useState<{ text: string; problem: boolean } | null>(null)
  const exportApp = async () => {
    setStatus(null)
    const reply = await window.owlto.miniapps.exportShare(appId)
    if (!reply.ok) {
      setStatus({ text: reply.error.message || t('miniapps.share.exportFailed'), problem: true })
      throw new Error(reply.error.message)
    }
    const result = reply.value
    if (result.kind === 'canceled') return 'quiet' as const
    if (result.kind === 'saved') {
      setStatus({ text: t('miniapps.share.exported', { file: result.fileName }), problem: false })
      return 'done' as const
    }
    setStatus({
      text:
        result.kind === 'buildFailed'
          ? t('miniapps.share.buildFailed')
          : t(`miniapps.share.problem.${result.problem}`),
      problem: true
    })
    throw new Error(result.kind)
  }
  return (
    <SettingsGroup title={t('miniapps.share.title')}>
      <SettingsLine label={t('miniapps.share.export')}>
        <ActionButton
          variant="outline"
          size="sm"
          icon={<FileExportIcon size={14} />}
          onAction={exportApp}
        >
          {t('miniapps.share.exportButton')}
        </ActionButton>
      </SettingsLine>
      <SettingsLine
        label={status?.text ?? t('miniapps.share.exportHint')}
        tone={status?.problem ? 'problem' : 'muted'}
      />
    </SettingsGroup>
  )
}

function CallLog({ detail }: { detail: MiniappDetail }) {
  const { t, i18n } = useTranslation()
  if (!(detail.manifest?.permissions.includes('ai') ?? false) && detail.calls.length === 0)
    return null
  return (
    <SettingsGroup
      title={t('miniapps.settings.calls')}
      aside={t('miniapps.settings.usage', {
        minute: detail.usage.lastMinute,
        day: detail.usage.lastDay
      })}
    >
      {detail.calls.length === 0 ? (
        <SettingsLine label={t('miniapps.settings.callsNone')} tone="muted" />
      ) : (
        <ol className="miniapp-settings-calls">
          {detail.calls.map((call) => (
            <CallRow call={call} language={i18n.language} key={call.id} />
          ))}
        </ol>
      )}
    </SettingsGroup>
  )
}

function CallRow({ call, language }: { call: MiniappAiCall; language: string }) {
  const { t } = useTranslation()
  const when = new Date(call.startedAt).toLocaleString(language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
  const facts = [
    call.method,
    call.model ? `${t(`agent.${call.agent}`)} · ${call.model}` : t(`agent.${call.agent}`),
    t('miniapps.settings.seconds', { value: (call.durationMs / 1000).toFixed(1) }),
    t('miniapps.settings.tokens', { input: call.inputTokens, output: call.outputTokens }),
    call.costUsd === null ? null : `$${call.costUsd.toFixed(4)}`
  ].filter(Boolean)
  return (
    <li data-status={call.status}>
      <div>
        <time dateTime={call.startedAt}>{when}</time>
        <span>
          {call.status === 'ok' ? t('miniapps.settings.ok') : t('miniapps.settings.failed')}
        </span>
      </div>
      <small>{facts.join(' · ')}</small>
      {call.error ? <small className="miniapp-settings-error">{call.error}</small> : null}
    </li>
  )
}

/** The preset choices, with the saved value added when it is not one of them. */
function withValue(presets: number[], value: number): number[] {
  return presets.includes(value) ? presets : [...presets, value].sort((a, b) => a - b)
}
