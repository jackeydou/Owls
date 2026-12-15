import type { ThreadTitleSettings } from '@owlto/sdk/shared/thread-titles'
import { Switch } from '@renderer/components/ui/switch'
import { useTranslation } from 'react-i18next'
import { AgentModelRows } from '../app/AgentModelRows'
import { SettingRow } from '../app/SettingRow'
import { useAppStore } from '../app/store'

/** Whether new threads get a summarized title, and which agent and model write it. */
export function ThreadTitleSection() {
  const { t } = useTranslation()
  const titles = useAppStore((s) => s.settings.titles)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const save = (next: Partial<ThreadTitleSettings>) => {
    const settings = useAppStore.getState().settings
    void saveSettings({ ...settings, titles: { ...settings.titles, ...next } })
  }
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
