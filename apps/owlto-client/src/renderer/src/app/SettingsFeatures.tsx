import { Switch } from '@renderer/components/ui/switch'
import { useTranslation } from 'react-i18next'
import { NotesICloudSetting } from '../cards/SettingsNotes'
import { SettingRow } from './SettingRow'
import { useAppStore } from './store'

/** Switches that turn features on or off; ones still changing carry a Beta badge. */
export function FeaturesSettingsPane() {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const initialize = useAppStore((s) => s.initialize)
  const { experiments } = settings
  return (
    <section className="owlto-settings-section">
      <h2>{t('features.title')}</h2>
      <SettingRow
        label={t('features.memoryPage')}
        htmlFor="features-memory-page"
        description={t('features.memoryPageHelp')}
      >
        <Switch
          id="features-memory-page"
          checked={experiments.memoryPage}
          onCheckedChange={(memoryPage) =>
            void saveSettings({ ...settings, experiments: { ...experiments, memoryPage } })
          }
        />
      </SettingRow>
      <SettingRow
        label={t('features.manualDreaming')}
        htmlFor="features-manual-dreaming"
        beta
        description={
          experiments.manualDreaming && !settings.memory.learn
            ? `${t('features.manualDreamingHelp')} ${t('features.learnOff')}`
            : t('features.manualDreamingHelp')
        }
      >
        <Switch
          id="features-manual-dreaming"
          checked={experiments.manualDreaming}
          onCheckedChange={(manualDreaming) =>
            void saveSettings({ ...settings, experiments: { ...experiments, manualDreaming } })
          }
        />
      </SettingRow>
      <SettingRow
        label={t('features.miniapps')}
        htmlFor="features-miniapps"
        beta
        description={t('features.miniappsHelp')}
      >
        <Switch
          id="features-miniapps"
          checked={experiments.miniapps}
          onCheckedChange={async (miniapps) => {
            await saveSettings({ ...settings, experiments: { ...experiments, miniapps } })
            // The Apps project appears or goes away with the switch.
            await initialize()
          }}
        />
      </SettingRow>
      <NotesICloudSetting />
    </section>
  )
}
