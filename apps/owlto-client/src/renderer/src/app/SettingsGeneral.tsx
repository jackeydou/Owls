import { PaletteIcon, RefreshIcon, UserIcon } from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { useTranslation } from 'react-i18next'
import { settingsSchema, skinSchema } from '../../../shared/app'
import { UpdatesSettings } from '../updates/SettingsUpdates'
import { AppLogoSetting } from './AppLogoSetting'
import { SettingRow } from './SettingRow'
import { ProfileSettings } from './SettingsProfile'
import { SettingsTabs } from './SettingsTabs'
import { type GeneralSettingsTab, useAppStore } from './store'

/** Settings → General → Appearance: theme, style, language, and the app logo. */
function AppearanceSettings() {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  return (
    <>
      <SettingRow label={t('theme')} htmlFor="owlto-theme">
        <Select
          id="owlto-theme"
          value={settings.theme}
          onChange={(event) =>
            void saveSettings({
              ...settings,
              theme: settingsSchema.shape.theme.parse(event.target.value)
            })
          }
        >
          {settingsSchema.shape.theme.options.map((theme) => (
            <option value={theme} key={theme}>
              {t(`theme.${theme}`)}
            </option>
          ))}
        </Select>
      </SettingRow>
      <SettingRow label={t('skin')} htmlFor="owlto-skin" description={t('skinHelp')}>
        <Select
          id="owlto-skin"
          value={settings.skin}
          onChange={(event) =>
            void saveSettings({
              ...settings,
              skin: skinSchema.parse(event.target.value)
            })
          }
        >
          {skinSchema.options.map((skin) => (
            <option value={skin} key={skin}>
              {t(`skin.${skin}`)}
            </option>
          ))}
        </Select>
      </SettingRow>
      <SettingRow label={t('language')} htmlFor="owlto-language">
        <Select
          id="owlto-language"
          value={settings.language}
          onChange={(event) =>
            void saveSettings({
              ...settings,
              language: settingsSchema.shape.language.parse(event.target.value)
            })
          }
        >
          <option value="en">English</option>
          <option value="zh-CN">简体中文</option>
        </Select>
      </SettingRow>
      <AppLogoSetting />
    </>
  )
}

const GENERAL_PANES: Record<GeneralSettingsTab, () => React.JSX.Element> = {
  profile: ProfileSettings,
  appearance: AppearanceSettings,
  updates: UpdatesSettings
}

/** The user's profile, how the app looks, and its updates, one tab each. */
export function GeneralSettingsPane() {
  const { t } = useTranslation()
  const current = useAppStore((s) => s.settingsGeneralTab)
  const showGeneralSettings = useAppStore((s) => s.showGeneralSettings)
  const Pane = GENERAL_PANES[current]
  return (
    // The Updates tab fills the page, so its device id sits at the very bottom.
    <section
      className={`owlto-settings-section${current === 'updates' ? ' owlto-updates-section' : ''}`}
    >
      <h2>{t('general.title')}</h2>
      <SettingsTabs<GeneralSettingsTab>
        label={t('general.title')}
        tabs={[
          { id: 'profile', label: t('profile.title'), icon: <UserIcon size={15} /> },
          { id: 'appearance', label: t('appearance'), icon: <PaletteIcon size={15} /> },
          { id: 'updates', label: t('updates.title'), icon: <RefreshIcon size={15} /> }
        ]}
        current={current}
        onSelect={showGeneralSettings}
      >
        <Pane />
      </SettingsTabs>
    </section>
  )
}
