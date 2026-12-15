import type { MiniappSharePreview, MiniappSummary } from '@owlto/sdk/shared/miniapps'
import { ActionIconButton } from '@renderer/components/ui/action-button'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  BrainIcon,
  FileExportIcon,
  FileImportIcon,
  LoaderIcon,
  SlidersIcon,
  SparklesIcon
} from '@renderer/components/ui/icons'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MiniappImportDialog } from './MiniappImportDialog'
import { MiniappSettingsDialog } from './MiniappSettingsDialog'
import { MiniappSkillDialog } from './MiniappSkillDialog'
import './miniapps.css'

type Listing =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; apps: MiniappSummary[] }

/** Why the last open failed, shown under the list until the next open. */
type OpenFailure = { name: string; log: string }

/**
 * The right sidebar's mini apps: a list only. Clicking an app builds it and opens it in its
 * own window; the sidebar never runs an app itself. Each row also opens the app's settings.
 */
export function MiniappsPane() {
  const { t } = useTranslation()
  const [listing, setListing] = useState<Listing>({ kind: 'loading' })
  const [opening, setOpening] = useState<string | null>(null)
  const [failure, setFailure] = useState<OpenFailure | null>(null)
  const [settingsFor, setSettingsFor] = useState<string | null>(null)
  const [skillOpen, setSkillOpen] = useState(false)
  const [importing, setImporting] = useState<MiniappSharePreview | null>(null)
  const [shareProblem, setShareProblem] = useState<string | null>(null)

  const load = useCallback(async () => {
    const reply = await window.owlto.miniapps.list()
    setListing(
      reply.ok
        ? { kind: 'ready', apps: reply.value }
        : { kind: 'error', message: reply.error.message }
    )
  }, [])
  useEffect(() => {
    void load()
    // Agents outside Owlto add apps without telling it; coming back to Owlto reads them.
    const refresh = () => void load()
    window.addEventListener('focus', refresh)
    const stop = window.owlto.miniapps.onChanged(refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      stop()
    }
  }, [load])

  const open = async (app: MiniappSummary) => {
    if (opening) return
    setOpening(app.id)
    setFailure(null)
    try {
      const reply = await window.owlto.miniapps.open(app.id)
      if (!reply.ok) setFailure({ name: app.name, log: reply.error.message })
      else if (!reply.value.opened) setFailure({ name: app.name, log: reply.value.build.log })
      await load()
    } finally {
      setOpening(null)
    }
  }

  // Opens a shared app file; a file that fails its checks says why under the header.
  const openShare = async () => {
    setShareProblem(null)
    const reply = await window.owlto.miniapps.openShare()
    if (!reply.ok) {
      setShareProblem(reply.error.message || t('miniapps.share.importFailed'))
      throw new Error(reply.error.message)
    }
    const result = reply.value
    if (result.kind === 'invalid') {
      setShareProblem(t(`miniapps.share.problem.${result.problem}`))
      throw new Error(result.problem)
    }
    if (result.kind === 'ready') setImporting(result.preview)
    return 'quiet' as const
  }

  // Exports an app from its row, as its settings do; a problem shows under the header.
  const exportApp = async (app: MiniappSummary) => {
    setShareProblem(null)
    const reply = await window.owlto.miniapps.exportShare(app.id)
    if (!reply.ok) {
      setShareProblem(reply.error.message || t('miniapps.share.exportFailed'))
      throw new Error(reply.error.message)
    }
    const result = reply.value
    if (result.kind === 'canceled') return 'quiet' as const
    if (result.kind === 'saved') return 'done' as const
    setShareProblem(
      result.kind === 'buildFailed'
        ? t('miniapps.share.buildFailed')
        : t(`miniapps.share.problem.${result.problem}`)
    )
    throw new Error(result.kind)
  }

  return (
    <section className="router-right-pane miniapps-pane" aria-label={t('router.panel.miniapps')}>
      <header>
        <h2>{t('router.panel.miniapps')}</h2>
        <ActionIconButton
          size="sm"
          label={t('miniapps.share.importLabel')}
          tooltip={t('miniapps.share.import')}
          tooltipSide="left"
          icon={<FileImportIcon size={16} />}
          onAction={openShare}
        />
        <IconButton
          size="sm"
          label={t('miniapps.skill.openLabel')}
          tooltip={t('miniapps.skill.open')}
          tooltipSide="left"
          icon={<BrainIcon size={16} />}
          onClick={() => setSkillOpen(true)}
        />
      </header>
      {shareProblem ? (
        <p className="miniapps-share-problem" role="alert">
          {shareProblem}
        </p>
      ) : null}
      {listing.kind === 'loading' ? (
        <p>{t('miniapps.loading')}</p>
      ) : listing.kind === 'error' ? (
        <p role="alert">{listing.message}</p>
      ) : listing.apps.length === 0 ? (
        <p>{t('miniapps.empty')}</p>
      ) : (
        <ul className="router-right-cards miniapps-list" aria-label={t('router.panel.miniapps')}>
          {listing.apps.map((app) => {
            const busy = opening === app.id
            return (
              <li key={app.id}>
                <button
                  type="button"
                  aria-label={t('miniapps.open', { name: app.name })}
                  aria-busy={busy}
                  disabled={opening !== null}
                  onClick={() => void open(app)}
                >
                  <span className="miniapps-icon" aria-hidden>
                    {busy ? (
                      <LoaderIcon size={16} className="animate-spin" />
                    ) : (
                      <SparklesIcon size={16} />
                    )}
                  </span>
                  <span className="miniapps-text">
                    <strong>{app.name}</strong>
                    <small>
                      {busy
                        ? t('miniapps.opening')
                        : app.builtAt
                          ? t('miniapps.built')
                          : t('miniapps.notBuilt')}
                    </small>
                  </span>
                </button>
                <ActionIconButton
                  className="miniapps-row-action miniapps-export"
                  icon={<FileExportIcon size={15} />}
                  label={t('miniapps.share.exportLabel', { name: app.name })}
                  tooltip={t('miniapps.share.exportShort')}
                  onAction={() => exportApp(app)}
                />
                <IconButton
                  className="miniapps-row-action miniapps-settings"
                  icon={<SlidersIcon size={15} />}
                  label={t('miniapps.settings.open', { name: app.name })}
                  tooltip={t('miniapps.settings.openShort')}
                  onClick={() => setSettingsFor(app.id)}
                />
              </li>
            )
          })}
        </ul>
      )}
      {settingsFor ? (
        <MiniappSettingsDialog appId={settingsFor} onClose={() => setSettingsFor(null)} />
      ) : null}
      {skillOpen ? <MiniappSkillDialog onClose={() => setSkillOpen(false)} /> : null}
      {importing ? (
        <MiniappImportDialog preview={importing} onClose={() => setImporting(null)} />
      ) : null}
      {failure ? (
        <div className="miniapps-failure" role="alert">
          <p>{t('miniapps.openFailed', { name: failure.name })}</p>
          {failure.log ? <pre>{failure.log}</pre> : null}
        </div>
      ) : null}
    </section>
  )
}
