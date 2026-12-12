import { useTranslation } from 'react-i18next'
import { MINIAPP_SKILL_NAME } from '../../../shared/miniapps'
import { PathChangeButton, PathField, PathResetButton } from '../app/PathField'
import { SettingRow } from '../app/SettingRow'
import { useAppStore } from '../app/store'
import { useFilesStore } from '../files/store'

/** Settings → Features → Mini apps, while they are on: the Apps folder and the agent skill. */
export function MiniappsFeatureSettings() {
  const apps = useAppStore((s) => s.projects.find((project) => project.fixed === 'apps') ?? null)
  return (
    <>
      {apps ? <AppsFolderRow path={apps.path} /> : null}
      <SkillRow />
    </>
  )
}

/** The skill Owlto bundles for agents that build mini apps; clicking it opens the file viewer. */
function SkillRow() {
  const { t } = useTranslation()
  const leaveSettings = useAppStore((s) => s.leaveSettings)
  const openFile = useFilesStore((s) => s.openFile)
  return (
    <SettingRow label={t('features.miniappSkill')}>
      <PathField
        path={`${MINIAPP_SKILL_NAME}/SKILL.md`}
        kind="file"
        revealLabel={t('features.miniappSkillOpen')}
        onReveal={async () => {
          // The viewer lives in the main window's right sidebar, which Settings covers.
          leaveSettings()
          openFile({ ref: 'SKILL.md', base: { kind: 'miniappSkill' } })
        }}
      />
    </SettingRow>
  )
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
