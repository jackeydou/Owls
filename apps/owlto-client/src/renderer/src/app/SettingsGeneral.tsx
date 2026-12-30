import { type SendKey, sendKeySchema, settingsSchema, skinSchema } from '@owlto/sdk/shared/app'
import { GOAL_CHECK_MINUTES, goalCheckMinutesSchema } from '@owlto/sdk/shared/goals'
import { Button } from '@renderer/components/ui/button'
import { SegmentedControl } from '@renderer/components/ui/segmented-control'
import { Select } from '@renderer/components/ui/select'
import { Switch } from '@renderer/components/ui/switch'
import { useTranslation } from 'react-i18next'
import { UpdatesSettings } from '../updates/SettingsUpdates'
import { AppLogoSetting } from './AppLogoSetting'
import { SettingRow } from './SettingRow'
import { LocalDeviceSettings } from './SettingsDevice'
import { ProfileSettings } from './SettingsProfile'
import { useAppStore } from './store'

/** Settings → General, Appearance section: theme, style, language, and the app logo. */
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

/** Which key sends a message from every message box; the other one starts a new line. */
function SendKeyRow() {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  return (
    <SettingRow label={t('sendKey')} description={t('sendKeyBody')}>
      <SegmentedControl<SendKey>
        label={t('sendKey')}
        value={settings.sendKey}
        options={sendKeySchema.options.map((value) => ({ value, label: t(`sendKey.${value}`) }))}
        onValueChange={(sendKey) => void saveSettings({ ...settings, sendKey })}
      />
    </SettingRow>
  )
}

/** System notifications and the dock badge for workers waiting on the user. */
function RequestNotificationsRow() {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  return (
    <SettingRow
      label={t('requestNotifications')}
      htmlFor="worker-request-notifications"
      description={t('requestNotificationsBody')}
    >
      <Switch
        id="worker-request-notifications"
        checked={settings.requestNotifications}
        onCheckedChange={(requestNotifications) =>
          void saveSettings({ ...settings, requestNotifications })
        }
      />
    </SettingRow>
  )
}

/** How often Owlto looks at active channel goals and wakes the agent for ready tasks. */
function GoalCheckRow() {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  return (
    <SettingRow label={t('goals.checkEvery')} htmlFor="goal-check-minutes">
      <Select
        id="goal-check-minutes"
        value={String(settings.goalCheckMinutes)}
        onChange={(event) =>
          void saveSettings({
            ...settings,
            goalCheckMinutes: goalCheckMinutesSchema.parse(Number(event.target.value))
          })
        }
      >
        {GOAL_CHECK_MINUTES.map((minutes) => (
          <option value={minutes} key={minutes}>
            {t(`goals.every.${minutes}`)}
          </option>
        ))}
      </Select>
    </SettingRow>
  )
}

/** The user's profile, this device's assistant, how the app looks, and its updates, one after another. */
export function GeneralSettingsPane() {
  const skipped = useAppStore((s) => s.settings.onboarding === 'skipped')
  const hidden = useAppStore((s) => s.settings.guide.hidden)
  const update = useAppStore((s) => s.updateGuide)
  const show = useAppStore((s) => s.showGuide)
  const { t } = useTranslation()
  return (
    // Fills the page, so the Updates device id sits at the very bottom.
    <section className="owlto-settings-section owlto-updates-section">
      <h2>{t('general.title')}</h2>
      <h3 className="owlto-settings-heading">{t('profile.title')}</h3>
      <ProfileSettings />
      <h3 className="owlto-settings-heading">{t('thisDevice.title')}</h3>
      <LocalDeviceSettings />
      <h3 className="owlto-settings-heading">{t('appearance')}</h3>
      <AppearanceSettings />
      <SettingRow label={t('guide.title')}>
        <Button size="sm" variant="outline" onClick={show}>
          {t('guide.open')}
        </Button>
      </SettingRow>
      {skipped ? (
        <SettingRow label={t('guide.visible')} htmlFor="show-guide">
          <Switch
            id="show-guide"
            checked={!hidden}
            onCheckedChange={(visible) => void update({ hidden: !visible })}
          />
        </SettingRow>
      ) : null}
      <h3 className="owlto-settings-heading">{t('messages.title')}</h3>
      <SendKeyRow />
      <h3 className="owlto-settings-heading">{t('goals.title')}</h3>
      <GoalCheckRow />
      <h3 className="owlto-settings-heading">{t('notifications.title')}</h3>
      <RequestNotificationsRow />
      <h3 className="owlto-settings-heading">{t('updates.title')}</h3>
      <UpdatesSettings />
    </section>
  )
}
