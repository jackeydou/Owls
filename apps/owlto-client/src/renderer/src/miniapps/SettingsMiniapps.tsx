import { MINIAPP_SKILL_NAME } from '@owlto/sdk/shared/miniapps'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PathChangeButton, PathField, PathResetButton } from '../app/PathField'
import { SettingRow } from '../app/SettingRow'
import { useAppStore } from '../app/store'
import { MiniappSkillViewer } from './MiniappSkillViewer'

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

/** The skill Owlto bundles for agents that build mini apps; clicking it shows it here. */
function SkillRow() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <SettingRow label={t('features.miniappSkill')}>
      <PathField
        path={`${MINIAPP_SKILL_NAME}/SKILL.md`}
        kind="file"
        revealLabel={t('features.miniappSkillOpen')}
        onReveal={async () => setOpen(true)}
      />
      {open ? <MiniappSkillViewer onClose={() => setOpen(false)} /> : null}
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
