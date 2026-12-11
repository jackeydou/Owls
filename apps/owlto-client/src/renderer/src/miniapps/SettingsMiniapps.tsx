import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { FolderOpenIcon } from '@renderer/components/ui/icons'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingRow } from '../app/SettingRow'
import { useAppStore } from '../app/store'
import { MiniappSkillDialog } from './MiniappSkillDialog'

/** Settings → Features → Mini apps, while they are on: the Apps folder and the agent skill. */
export function MiniappsFeatureSettings() {
  const apps = useAppStore((s) => s.projects.find((project) => project.fixed === 'apps') ?? null)
  return (
    <>
      {apps ? <AppsFolderRow path={apps.path} /> : null}
      <MiniappSkillRow />
    </>
  )
}

/**
 * The Apps project's folder, which the user may move. Apps already in the old folder stay
 * there; the row says so before the user picks.
 */
function AppsFolderRow({ path }: { path: string }) {
  const { t } = useTranslation()
  const custom = useAppStore((s) => s.settings.appsPath)
  const selectAppsFolder = useAppStore((s) => s.selectAppsFolder)
  const resetAppsFolder = useAppStore((s) => s.resetAppsFolder)
  return (
    <SettingRow
      label={t('projectSettings.appsFolder')}
      description={t('projectSettings.appsFolderHelp')}
      detail={<code className="owlto-path">{path}</code>}
    >
      <div className="owlto-settings-actions">
        {custom ? (
          <ActionButton size="sm" variant="ghost" onAction={resetAppsFolder}>
            {t('projectSettings.appsFolderReset')}
          </ActionButton>
        ) : null}
        <ActionButton
          size="sm"
          variant="outline"
          icon={<FolderOpenIcon size={16} />}
          // The new path appears in the row, so the button only needs to show it is working.
          onAction={async () => void (await selectAppsFolder())}
        >
          {t('projectSettings.appsFolderChoose')}
        </ActionButton>
      </div>
    </SettingRow>
  )
}

/** Installs the mini app skill into coding agents' skills folders, from a dialog. */
function MiniappSkillRow() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <SettingRow label={t('miniapps.skill.title')} description={t('miniapps.skill.rowHelp')}>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {t('miniapps.skill.manage')}
      </Button>
      {open ? <MiniappSkillDialog onClose={() => setOpen(false)} /> : null}
    </SettingRow>
  )
}
