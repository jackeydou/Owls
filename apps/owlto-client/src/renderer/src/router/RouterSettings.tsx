import {
  BUILTIN_ROUTER_ENABLED,
  type OwltoModelSettings,
  owltoModelSchema,
  owltoProviderSchema,
  owltoThinkingSchema,
  type RouterSettings,
  WORKTREE_CLEANUP_MAX_DAYS,
  WORKTREE_CLEANUP_PRESETS,
  worktreeCleanupDaysSchema
} from '@owlto/sdk/shared/router'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { CheckIcon, KeyIcon } from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { Switch } from '@renderer/components/ui/switch'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingRow } from '../app/SettingRow'
import { useAppStore } from '../app/store'
import { useRouterStore } from './store'

function draftFrom(model: OwltoModelSettings | null): OwltoModelSettings {
  return model ?? { provider: 'anthropic', model: '', thinking: 'low', baseUrl: null }
}

function useRouterSaver() {
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  return async (router: typeof settings.router) => {
    await saveSettings({ ...settings, router })
  }
}

/** The built-in engine's model and key, while a user is still on that engine. */
export function BuiltinEngineRows() {
  const builtin = useAppStore((s) => BUILTIN_ROUTER_ENABLED || s.settings.router.engine === 'owlto')
  return builtin ? <OwltoModelFields /> : null
}

/** Whether workers that edit code run side by side, each on its own branch. */
export function WorktreesRow() {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveRouter = useRouterSaver()
  return (
    <SettingRow
      label={t('routerSettings.worktrees')}
      htmlFor="router-worktrees"
      description={t('routerSettings.worktreesHelp')}
    >
      <Switch
        id="router-worktrees"
        checked={settings.router.worktrees}
        onCheckedChange={(worktrees) => void saveRouter({ ...settings.router, worktrees })}
      />
    </SettingRow>
  )
}

const isPreset = (days: number) => (WORKTREE_CLEANUP_PRESETS as readonly number[]).includes(days)

/** How long a finished worker's worktree stays before its folder is removed: a preset or custom days. */
export function WorktreeCleanupRow() {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveRouter = useRouterSaver()
  const days = settings.router.worktreeCleanupDays
  const [custom, setCustom] = useState(() => !isPreset(days))
  const [draft, setDraft] = useState(String(days))
  useEffect(() => {
    setDraft(String(days))
    if (!isPreset(days)) setCustom(true)
  }, [days])
  const save = (next: number) => {
    if (next !== days) void saveRouter({ ...settings.router, worktreeCleanupDays: next })
  }
  const commit = () => {
    const parsed = worktreeCleanupDaysSchema.safeParse(Number(draft.trim()))
    if (parsed.success) save(parsed.data)
    else setDraft(String(days))
  }
  if (!settings.router.worktrees) return null
  return (
    <SettingRow label={t('routerSettings.worktreeCleanup')} htmlFor="router-worktree-cleanup">
      <div className="owlto-worktree-cleanup">
        {custom ? (
          <span className="owlto-worktree-cleanup-days">
            <input
              className="router-input"
              type="number"
              inputMode="numeric"
              min={1}
              max={WORKTREE_CLEANUP_MAX_DAYS}
              step={1}
              aria-label={t('routerSettings.worktreeCleanupCustomDays')}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
                if (event.key === 'Escape') setDraft(String(days))
              }}
            />
            <span aria-hidden="true">{t('routerSettings.worktreeCleanupUnit')}</span>
          </span>
        ) : null}
        <Select
          id="router-worktree-cleanup"
          value={custom ? 'custom' : String(days)}
          onChange={(event) => {
            const value = event.target.value
            if (value === 'custom') {
              setCustom(true)
              return
            }
            setCustom(false)
            save(Number(value))
          }}
        >
          {WORKTREE_CLEANUP_PRESETS.map((preset) => (
            <option value={preset} key={preset}>
              {t('routerSettings.worktreeCleanupDays', { count: preset })}
            </option>
          ))}
          <option value="custom">{t('routerSettings.worktreeCleanupCustom')}</option>
        </Select>
      </div>
    </SettingRow>
  )
}

/**
 * Provider, model, and key for the built-in engine; the model is saved only when valid.
 * `guided` saves both with one button, since a saved model ends the guide.
 */
export function OwltoModelFields({
  guided = false,
  onGuidedSave
}: {
  guided?: boolean
  /** Onboarding saves the Router itself, with the rest of its step. */
  onGuidedSave?: (router: RouterSettings) => Promise<void>
}) {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const { providers, loadProviders, setKey, removeKey } = useRouterStore()
  const [draft, setDraft] = useState(() => draftFrom(settings.router.owlto))
  const [key, setKeyText] = useState('')
  const [savingKey, setSavingKey] = useState(false)
  useEffect(() => {
    void loadProviders()
  }, [loadProviders])
  useEffect(() => {
    setDraft(draftFrom(settings.router.owlto))
  }, [settings.router.owlto])
  const provider = providers.find((p) => p.id === draft.provider)
  const custom = draft.provider === 'custom'
  const valid = owltoModelSchema.safeParse({
    ...draft,
    baseUrl: custom ? draft.baseUrl : null
  })
  const unchanged = JSON.stringify(settings.router.owlto) === JSON.stringify(valid.data ?? null)
  async function saveRouter(router: typeof settings.router) {
    await saveSettings({ ...settings, router })
  }
  async function saveKey() {
    if (!key.trim()) return
    setSavingKey(true)
    if (await setKey(draft.provider, key.trim())) setKeyText('')
    setSavingKey(false)
  }
  async function finish() {
    if (!valid.success) return
    setSavingKey(true)
    const keyed = !key.trim() || (await setKey(draft.provider, key.trim()))
    const router = { ...settings.router, owlto: valid.data }
    if (keyed) await (onGuidedSave ? onGuidedSave(router) : saveRouter(router))
    setSavingKey(false)
  }
  const keyMissing = !custom && !provider?.configured && !key.trim()
  return (
    <>
      <SettingRow label={t('routerSettings.provider')} htmlFor="router-provider">
        <Select
          id="router-provider"
          value={draft.provider}
          onChange={(event) =>
            setDraft({
              ...draft,
              provider: owltoProviderSchema.parse(event.target.value),
              model: ''
            })
          }
        >
          {providers.map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </SettingRow>
      {custom ? (
        <SettingRow label={t('routerSettings.baseUrl')} htmlFor="router-base-url">
          <input
            id="router-base-url"
            className="router-input"
            value={draft.baseUrl ?? ''}
            placeholder="http://127.0.0.1:11434/v1"
            onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value || null })}
          />
        </SettingRow>
      ) : null}
      <SettingRow label={t('routerSettings.model')} htmlFor="router-model">
        {custom ? (
          <input
            id="router-model"
            className="router-input"
            value={draft.model}
            placeholder={t('routerSettings.modelPlaceholder')}
            onChange={(event) => setDraft({ ...draft, model: event.target.value })}
          />
        ) : (
          <Select
            id="router-model"
            value={draft.model}
            onChange={(event) => setDraft({ ...draft, model: event.target.value })}
          >
            <option value="">{t('routerSettings.chooseModel')}</option>
            {(provider?.models ?? []).map((m) => (
              <option value={m.id} key={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        )}
      </SettingRow>
      <SettingRow label={t('routerSettings.thinking')} htmlFor="router-thinking">
        <Select
          id="router-thinking"
          value={draft.thinking}
          onChange={(event) =>
            setDraft({ ...draft, thinking: owltoThinkingSchema.parse(event.target.value) })
          }
        >
          {owltoThinkingSchema.options.map((level) => (
            <option value={level} key={level}>
              {t(`routerSettings.thinking.${level}`)}
            </option>
          ))}
        </Select>
      </SettingRow>
      {guided ? null : (
        <div className="owlto-settings-actions">
          <Button
            size="sm"
            disabled={!valid.success || unchanged}
            onClick={() =>
              valid.success && void saveRouter({ ...settings.router, owlto: valid.data })
            }
          >
            <CheckIcon size={16} />
            {t('routerSettings.saveModel')}
          </Button>
        </div>
      )}
      <SettingRow
        label={
          <>
            {t('routerSettings.apiKey')}
            {custom ? <small> · {t('routerSettings.apiKeyOptional')}</small> : null}
          </>
        }
        htmlFor="router-key"
        description={guided ? null : t('routerSettings.keyHelp')}
      >
        <input
          id="router-key"
          className="router-input"
          type="password"
          autoComplete="off"
          value={key}
          placeholder={
            provider?.configured
              ? t('routerSettings.keyConfigured')
              : t('routerSettings.apiKeyPlaceholder')
          }
          onChange={(event) => setKeyText(event.target.value)}
        />
      </SettingRow>
      {guided ? <p className="router-settings-help">{t('routerSettings.keyHelp')}</p> : null}
      {guided ? (
        <div className="owlto-settings-actions">
          <Button
            size="sm"
            className="router-guide-continue"
            disabled={!valid.success || keyMissing}
            pending={savingKey}
            onClick={() => void finish()}
          >
            {t('router.guideContinue')}
          </Button>
        </div>
      ) : (
        <div className="owlto-settings-actions">
          <Button
            size="sm"
            disabled={!key.trim()}
            pending={savingKey}
            onClick={() => void saveKey()}
          >
            <KeyIcon size={16} />
            {t('routerSettings.saveKey')}
          </Button>
          {provider?.configured ? (
            <ActionButton size="sm" variant="outline" onAction={() => removeKey(draft.provider)}>
              {t('routerSettings.removeKey')}
            </ActionButton>
          ) : null}
        </div>
      )}
    </>
  )
}
