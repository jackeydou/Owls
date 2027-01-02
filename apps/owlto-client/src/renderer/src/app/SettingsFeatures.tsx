import type { AppSettings } from '@owlto/sdk/shared/app'
import { Switch } from '@renderer/components/ui/switch'
import { useTranslation } from 'react-i18next'
import { NotesICloudSetting } from '../cards/SettingsNotes'
import { GoalCheckRow } from '../goals/SettingsGoals'
import { MiniappsFeatureSettings } from '../miniapps/SettingsMiniapps'
import { SettingRow } from './SettingRow'
import { useAppStore } from './store'

type FeatureKey = keyof AppSettings['features']

/** Switches that turn features on or off, grouped by feature; ones still changing say Beta. */
export function FeaturesSettingsPane() {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const initialize = useAppStore((s) => s.initialize)
  const { experiments, features } = settings
  const saveFeature = (key: FeatureKey, on: boolean) =>
    saveSettings({ ...settings, features: { ...features, [key]: on } })
  return (
    <section className="owlto-settings-section owlto-features">
      <h2>{t('features.title')}</h2>

      <h3 className="owlto-settings-heading">{t('features.conversation')}</h3>
      <SettingRow
        label={t('features.hideThreads')}
        htmlFor="features-hide-threads"
        description={t('features.hideThreadsHelp')}
      >
        <Switch
          id="features-hide-threads"
          checked={features.hideThreads}
          onCheckedChange={(on) => void saveFeature('hideThreads', on)}
        />
      </SettingRow>

      <h3 className="owlto-settings-heading">{t('memory.title')}</h3>
      <SettingRow
        label={t('features.memoryPage')}
        htmlFor="features-memory-page"
        description={t('features.memoryPageHelp')}
      >
        <Switch
          id="features-memory-page"
          checked={features.memoryPage}
          onCheckedChange={(on) => void saveFeature('memoryPage', on)}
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

      <h3 className="owlto-settings-heading">{t('cards.title')}</h3>
      <SettingRow
        label={t('features.notes')}
        htmlFor="features-notes"
        description={t('features.notesHelp')}
      >
        <Switch
          id="features-notes"
          checked={features.notes}
          onCheckedChange={(on) => void saveFeature('notes', on)}
        />
      </SettingRow>
      {features.notes ? <NotesICloudSetting /> : null}

      <h3 className="owlto-settings-heading">{t('router.panel.miniapps')}</h3>
      <SettingRow
        label={t('features.miniapps')}
        htmlFor="features-miniapps"
        beta
        description={t('features.miniappsHelp')}
      >
        <Switch
          id="features-miniapps"
          checked={features.miniapps}
          onCheckedChange={async (on) => {
            await saveFeature('miniapps', on)
            // The Apps project appears or goes away with the switch.
            await initialize()
          }}
        />
      </SettingRow>
      {features.miniapps ? <MiniappsFeatureSettings /> : null}

      <h3 className="owlto-settings-heading">{t('goals.title')}</h3>
      <SettingRow
        label={t('features.goals')}
        htmlFor="features-goals"
        beta
        description={t('features.goalsHelp')}
      >
        <Switch
          id="features-goals"
          checked={features.goals}
          onCheckedChange={(on) => void saveFeature('goals', on)}
        />
      </SettingRow>
      {features.goals ? <GoalCheckRow /> : null}

      <h3 className="owlto-settings-heading">{t('router.panel.workflows')}</h3>
      <SettingRow
        label={t('features.workflows')}
        htmlFor="features-workflows"
        beta
        description={t('features.workflowsHelp')}
      >
        <Switch
          id="features-workflows"
          checked={features.workflows}
          onCheckedChange={(on) => void saveFeature('workflows', on)}
        />
      </SettingRow>
    </section>
  )
}
