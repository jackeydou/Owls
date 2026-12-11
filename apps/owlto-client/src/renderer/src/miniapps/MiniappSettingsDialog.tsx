import { agentConnection, isAgentReady, useAppStore } from '@renderer/app/store'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import { TrashIcon, XIcon } from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { ShortcutRecorder } from '@renderer/components/ui/shortcut-recorder'
import { Switch } from '@renderer/components/ui/switch'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type AgentProvider, providerSchema } from '../../../shared/agents'
import { dreamingProvider } from '../../../shared/memory'
import type {
  MiniappAiCall,
  MiniappAppSettings,
  MiniappCapability,
  MiniappDetail
} from '../../../shared/miniapps'
import { SystemSection } from './MiniappSystemSection'
import './miniapp-settings.css'

const PER_MINUTE = [5, 10, 20, 50, 100]
const PER_DAY = [50, 100, 200, 500, 1000, 5000]

type Loaded =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; detail: MiniappDetail }

/**
 * One mini app's settings, opened from the sidebar's list: its global hotkey, which agent and
 * model answer its AI calls, how many it may make, which of its declared hosts it may reach,
 * whether it may use AI at all, and its recent calls. Changes save together.
 */
export function MiniappSettingsDialog({ appId, onClose }: { appId: string; onClose: () => void }) {
  const { t } = useTranslation()
  const titleId = useId()
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' })
  const [draft, setDraft] = useState<MiniappAppSettings | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const show = (detail: MiniappDetail) => {
    setLoaded({ kind: 'ready', detail })
    setDraft(detail.settings)
  }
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
  const dirty = Boolean(
    detail && draft && JSON.stringify(draft) !== JSON.stringify(detail.settings)
  )

  const save = async () => {
    if (!draft) return 'quiet'
    setSaveError(null)
    const reply = await window.owlto.miniapps.saveSettings({ appId, ...draft })
    if (!reply.ok) {
      setSaveError(reply.error.message || t('miniapps.settings.saveFailed'))
      throw new Error(reply.error.message)
    }
    show(reply.value)
    return 'done'
  }
  const revoke = async (capability: MiniappCapability) => {
    const reply = await window.owlto.miniapps.revoke({ appId, capability })
    if (!reply.ok) throw new Error(reply.error.message)
    // Unsaved edits stay; only the permission line changes.
    setLoaded({ kind: 'ready', detail: reply.value })
    return 'done'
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
    <Dialog onClose={onClose} aria-labelledby={titleId} className="miniapp-settings">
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
        <p className="miniapp-settings-note" role="alert">
          {loaded.message || t('miniapps.settings.loadFailed')}
        </p>
      ) : detail && draft ? (
        <>
          {detail.manifestProblem ? (
            <p className="miniapp-settings-problem" role="alert">
              {t('miniapps.settings.manifestProblem', { problem: detail.manifestProblem })}
            </p>
          ) : null}
          <OpenSection
            detail={detail}
            draft={draft}
            onChange={(hotkey) => setDraft({ ...draft, hotkey })}
          />
          <AiSection
            detail={detail}
            draft={draft}
            onChange={(next) => setDraft({ ...draft, ...next })}
            onRevoke={() => revoke('ai')}
          />
          <SystemSection detail={detail} onRevoke={revoke} />
          <NetworkSection
            detail={detail}
            draft={draft}
            onChange={(hosts) => setDraft({ ...draft, hosts })}
          />
          <CallLog detail={detail} />
          {saveError ? (
            <p className="miniapp-settings-problem" role="alert">
              {saveError}
            </p>
          ) : null}
          {confirmingDelete ? (
            <section className="miniapp-settings-delete" aria-labelledby={`${titleId}-delete`}>
              <p>
                <strong id={`${titleId}-delete`}>
                  {t('miniapps.settings.deleteConfirmTitle', { name: detail.name })}
                </strong>
                {t('miniapps.settings.deleteConfirmBody')}
              </p>
              {deleteError ? <p role="alert">{deleteError}</p> : null}
              <div className="miniapp-settings-foot">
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
              </div>
            </section>
          ) : null}
          <footer className="miniapp-settings-foot">
            <Button
              variant="danger"
              size="sm"
              className="miniapp-settings-delete-open"
              disabled={confirmingDelete}
              onClick={() => setConfirmingDelete(true)}
            >
              <TrashIcon size={14} />
              {t('miniapps.settings.delete')}
            </Button>
            <Button variant="outline" size="sm" onClick={onClose}>
              {t('miniapps.settings.cancel')}
            </Button>
            <ActionButton
              size="sm"
              disabled={!dirty}
              onAction={save}
              doneLabel={t('miniapps.settings.saved')}
            >
              {t('miniapps.settings.save')}
            </ActionButton>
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
  const panel = detail.surface === 'panel'
  // The status is for the saved hotkey; an unsaved one has not been tried yet.
  const taken = detail.hotkeyStatus === 'taken' && draft.hotkey === detail.settings.hotkey
  return (
    <section className="miniapp-settings-section" aria-labelledby={`${id}-open`}>
      <h3 id={`${id}-open`}>{t('miniapps.settings.opening')}</h3>
      <p className="miniapp-settings-note">
        {panel ? t('miniapps.settings.opensPanel') : t('miniapps.settings.opensWindow')}
      </p>
      <div className="miniapp-settings-field">
        <span id={`${id}-hotkey`}>{t('miniapps.settings.hotkey')}</span>
        <ShortcutRecorder
          id={`${id}-recorder`}
          aria-labelledby={`${id}-hotkey`}
          value={draft.hotkey}
          onChange={onChange}
        />
      </div>
      {taken ? (
        <p className="miniapp-settings-problem" role="alert">
          {t('miniapps.settings.hotkeyTaken')}
        </p>
      ) : (
        <p className="miniapp-settings-note">
          {panel ? t('miniapps.settings.hotkeyPanel') : t('miniapps.settings.hotkeyWindow')}
        </p>
      )}
    </section>
  )
}

function AiSection({
  detail,
  draft,
  onChange,
  onRevoke
}: {
  detail: MiniappDetail
  draft: MiniappAppSettings
  onChange: (next: Partial<MiniappAppSettings>) => void
  onRevoke: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const id = useId()
  const settings = useAppStore((s) => s.settings)
  const codex = useAppStore((s) => s.connection)
  const claude = useAppStore((s) => s.claude)
  const cursor = useAppStore((s) => s.cursor)
  const antigravity = useAppStore((s) => s.antigravity)
  const state = { settings, connection: codex, claude, cursor, antigravity }
  const appsDefault = dreamingProvider(
    state.settings.miniapps.aiProvider,
    state.settings.router.engine
  )
  const declared = detail.manifest?.permissions.includes('ai') ?? false
  const provider = draft.aiProvider
  const connection = provider ? agentConnection(state, provider) : null
  const agentLabel = (agent: AgentProvider) =>
    isAgentReady(agentConnection(state, agent))
      ? t(`agent.${agent}`)
      : t('miniapps.settings.agentOffline', { agent: t(`agent.${agent}`) })
  const suggested = detail.manifest?.suggested ?? null
  const following = suggested
    ? suggested.agent === provider && (suggested.model ?? null) === draft.aiModel
    : true
  return (
    <section className="miniapp-settings-section" aria-labelledby={`${id}-ai`}>
      <h3 id={`${id}-ai`}>{t('miniapps.settings.ai')}</h3>
      <div className="miniapp-settings-line">
        <span>
          {!declared
            ? t('miniapps.settings.aiUndeclared')
            : detail.granted.includes('ai')
              ? t('miniapps.settings.aiAllowed')
              : t('miniapps.settings.aiAsks')}
        </span>
        {declared && detail.granted.includes('ai') ? (
          <ActionButton variant="danger" size="sm" onAction={onRevoke}>
            {t('miniapps.settings.revoke')}
          </ActionButton>
        ) : null}
      </div>
      <label className="miniapp-settings-field" htmlFor={`${id}-agent`}>
        <span>{t('miniapps.settings.agent')}</span>
        <Select
          id={`${id}-agent`}
          value={provider ?? ''}
          onChange={(event) => {
            const next = event.target.value ? providerSchema.parse(event.target.value) : null
            onChange({ aiProvider: next, aiModel: null })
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
      </label>
      {provider && connection ? (
        <label className="miniapp-settings-field" htmlFor={`${id}-model`}>
          <span>{t('miniapps.settings.model')}</span>
          <Select
            id={`${id}-model`}
            value={draft.aiModel ?? ''}
            onChange={(event) => onChange({ aiModel: event.target.value || null })}
          >
            <option value="">{t('miniapps.settings.modelDefault')}</option>
            {/* A saved model the agent no longer lists still shows, so saving keeps it. */}
            {draft.aiModel && !connection.models.some((m) => m.id === draft.aiModel) ? (
              <option value={draft.aiModel}>{draft.aiModel}</option>
            ) : null}
            {connection.models.map((m) => (
              <option value={m.id} key={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </label>
      ) : null}
      {suggested && !following ? (
        <div className="miniapp-settings-line">
          <span>
            {t('miniapps.settings.suggested', {
              agent: t(`agent.${suggested.agent}`),
              model: suggested.model ?? t('miniapps.settings.modelDefault')
            })}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onChange({ aiProvider: suggested.agent, aiModel: suggested.model })}
          >
            {t('miniapps.settings.useSuggested')}
          </Button>
        </div>
      ) : null}
      <label className="miniapp-settings-field" htmlFor={`${id}-minute`}>
        <span>{t('miniapps.settings.perMinute')}</span>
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
      </label>
      <label className="miniapp-settings-field" htmlFor={`${id}-day`}>
        <span>{t('miniapps.settings.perDay')}</span>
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
      </label>
    </section>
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
  return (
    <section className="miniapp-settings-section" aria-labelledby={`${id}-net`}>
      <h3 id={`${id}-net`}>{t('miniapps.settings.network')}</h3>
      {hosts.length === 0 ? (
        <p className="miniapp-settings-note">{t('miniapps.settings.networkNone')}</p>
      ) : (
        <>
          <p className="miniapp-settings-note">{t('miniapps.settings.networkHelp')}</p>
          <ul className="miniapp-settings-hosts">
            {hosts.map((host) => {
              const on = draft.hosts.includes(host)
              return (
                <li key={host}>
                  <code id={`${id}-${host}`}>{host}</code>
                  <Switch
                    checked={on}
                    aria-labelledby={`${id}-${host}`}
                    onCheckedChange={(next) =>
                      onChange(
                        next ? [...draft.hosts, host].sort() : draft.hosts.filter((h) => h !== host)
                      )
                    }
                  />
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}

function CallLog({ detail }: { detail: MiniappDetail }) {
  const { t, i18n } = useTranslation()
  const id = useId()
  return (
    <section className="miniapp-settings-section" aria-labelledby={`${id}-log`}>
      <h3 id={`${id}-log`}>{t('miniapps.settings.calls')}</h3>
      <p className="miniapp-settings-note">
        {t('miniapps.settings.usage', {
          minute: detail.usage.lastMinute,
          day: detail.usage.lastDay
        })}
      </p>
      {detail.calls.length === 0 ? (
        <p className="miniapp-settings-note">{t('miniapps.settings.callsNone')}</p>
      ) : (
        <ol className="miniapp-settings-calls">
          {detail.calls.map((call) => (
            <CallRow call={call} language={i18n.language} key={call.id} />
          ))}
        </ol>
      )}
    </section>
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
