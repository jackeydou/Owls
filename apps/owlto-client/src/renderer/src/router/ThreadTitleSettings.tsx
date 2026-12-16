import type { ThreadTitleSettings } from '@owlto/sdk/shared/thread-titles'
import { Switch } from '@renderer/components/ui/switch'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AgentModelRows } from '../app/AgentModelRows'
import { PathField } from '../app/PathField'
import { SettingRow } from '../app/SettingRow'
import { useAppStore } from '../app/store'

/** The message router's own folder: MEMORY.md, daily summaries, and its routing log. */
function RouterNotesRow() {
  const { t } = useTranslation()
  const inboxRouterFolder = useAppStore((s) => s.inboxRouterFolder)
  const revealFolder = useAppStore((s) => s.revealFolder)
  const [folder, setFolder] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void inboxRouterFolder().then((path) => {
      if (live) setFolder(path)
    })
    return () => {
      live = false
    }
  }, [inboxRouterFolder])
  return (
    <SettingRow
      label={t('threadTitles.routerFolder')}
      description={t('threadTitles.routerFolderHelp')}
    >
      <PathField path={folder} onReveal={() => revealFolder({ kind: 'inboxRouter' })} />
    </SettingRow>
  )
}

/**
 * Whether new threads get a summarized title, and which agent and model write it. In
 * single-thread mode threads get no titles, and the same agent and model run the message router.
 */
export function ThreadTitleSection() {
  const { t } = useTranslation()
  const titles = useAppStore((s) => s.settings.titles)
  const single = useAppStore((s) => s.settings.features.singleThread)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const save = (next: Partial<ThreadTitleSettings>) => {
    const settings = useAppStore.getState().settings
    void saveSettings({ ...settings, titles: { ...settings.titles, ...next } })
  }
  if (single)
    return (
      <>
        <h3 className="owlto-settings-heading">{t('threadTitles.routerHeading')}</h3>
        <AgentModelRows
          id="thread-titles"
          value={titles}
          onChange={save}
          labels={{
            provider: t('threadTitles.provider'),
            providerDefault: 'threadTitles.routerProviderDefault',
            providerHelp: t('threadTitles.routerHelp'),
            model: t('threadTitles.model')
          }}
        />
        <RouterNotesRow />
      </>
    )
  return (
    <>
      <h3 className="owlto-settings-heading">{t('threadTitles.heading')}</h3>
      <SettingRow
        label={t('threadTitles.summarize')}
        htmlFor="thread-titles-summarize"
        description={t('threadTitles.summarizeHelp')}
      >
        <Switch
          id="thread-titles-summarize"
          checked={titles.summarize}
          onCheckedChange={(summarize) => save({ summarize })}
        />
      </SettingRow>
      {titles.summarize ? (
        <AgentModelRows
          id="thread-titles"
          value={titles}
          onChange={save}
          labels={{
            provider: t('threadTitles.provider'),
            providerDefault: 'threadTitles.providerDefault',
            model: t('threadTitles.model')
          }}
        />
      ) : null}
    </>
  )
}
