import {
  AppStoreIcon,
  FileCodeIcon,
  GitPullRequestIcon,
  GlobeIcon,
  SmartphoneIcon
} from '@renderer/components/ui/icons'
import { useTranslation } from 'react-i18next'
import { AppStoreAccountSettings } from '../app-store/SettingsAppStore'
import { BrowserSettings, SimulatorSettings } from './SettingsBrowser'
import { GitHubSettings } from './SettingsGitHub'
import { OpenArtifactsSettings } from './SettingsOpenArtifacts'
import { SettingsTabs } from './SettingsTabs'
import { type DevToolsSettingsTab, useAppStore } from './store'

const DEV_TOOL_PANES: Record<DevToolsSettingsTab, () => React.JSX.Element> = {
  github: GitHubSettings,
  openArtifacts: OpenArtifactsSettings,
  browser: BrowserSettings,
  simulator: SimulatorSettings,
  appStore: AppStoreAccountSettings
}

/** GitHub, OpenArtifacts, Owlto's browser, the iOS Simulator, and App Store Connect, one tab each. */
export function DevToolsSettingsPane() {
  const { t } = useTranslation()
  const current = useAppStore((s) => s.settingsDevToolsTab)
  const showDevToolsSettings = useAppStore((s) => s.showDevToolsSettings)
  const Pane = DEV_TOOL_PANES[current]
  return (
    <section className="owlto-settings-section">
      <h2>{t('devTools.title')}</h2>
      <p>{t('devTools.body')}</p>
      <SettingsTabs<DevToolsSettingsTab>
        label={t('devTools.title')}
        tabs={[
          { id: 'github', label: t('github.title'), icon: <GitPullRequestIcon size={15} /> },
          {
            id: 'openArtifacts',
            label: t('openArtifacts.title'),
            icon: <FileCodeIcon size={15} />
          },
          { id: 'browser', label: t('browserSettings.title'), icon: <GlobeIcon size={15} /> },
          {
            id: 'simulator',
            label: t('simulatorSettings.title'),
            icon: <SmartphoneIcon size={15} />
          },
          { id: 'appStore', label: t('appStore.title'), icon: <AppStoreIcon size={15} /> }
        ]}
        current={current}
        onSelect={showDevToolsSettings}
      >
        <Pane />
      </SettingsTabs>
    </section>
  )
}
