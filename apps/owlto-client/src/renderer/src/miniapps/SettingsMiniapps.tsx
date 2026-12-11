import { useTranslation } from 'react-i18next'
import { PathChangeButton, PathField, PathResetButton } from '../app/PathField'
import { SettingRow } from '../app/SettingRow'
import { useAppStore } from '../app/store'

/** Settings → Features → Mini apps, while they are on: the Apps folder. */
export function MiniappsFeatureSettings() {
  const apps = useAppStore((s) => s.projects.find((project) => project.fixed === 'apps') ?? null)
  return apps ? <AppsFolderRow path={apps.path} /> : null
}

/** The Apps project's folder, which the user may move; apps in the old folder stay there. */
function AppsFolderRow({ path }: { path: string }) {
  const { t } = useTranslation()
  const custom = useAppStore((s) => s.settings.appsPath)
  const selectAppsFolder = useAppStore((s) => s.selectAppsFolder)
  const resetAppsFolder = useAppStore((s) => s.resetAppsFolder)
  const revealFolder = useAppStore((s) => s.revealFolder)
  return (
    <SettingRow
      label={t('projectSettings.appsFolder')}
      description={t('projectSettings.appsFolderHelp')}
    >
      <PathField path={path} onReveal={() => revealFolder({ kind: 'apps' })}>
        {custom ? <PathResetButton onAction={resetAppsFolder} /> : null}
        <PathChangeButton onAction={selectAppsFolder} />
      </PathField>
    </SettingRow>
  )
}
