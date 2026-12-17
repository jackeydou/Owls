import {
  ASSISTANT_AVATARS,
  ASSISTANT_NAME_LIMIT,
  type AssistantSettings,
  randomAssistantName
} from '@owlto/sdk/shared/assistant'
import { Button } from '@renderer/components/ui/button'
import type { TFunction } from 'i18next'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { AssistantAvatar, assistantAvatarSrc, useLocalAssistant } from '../remote/assistant'
import { DraftText } from './DraftText'
import { SettingRow } from './SettingRow'
import { useAppStore } from './store'

/** "Barn owl, winking": an avatar id is `<owl>-<expression>`. */
function avatarLabel(t: TFunction, avatar: string): string {
  const cut = avatar.indexOf('-')
  return t('assistant.avatarLabel', {
    owl: t(`assistant.owl.${avatar.slice(0, cut)}`),
    expression: t(`assistant.expression.${avatar.slice(cut + 1)}`)
  })
}

/** Saves a change to this device's assistant, keeping the rest of the settings. */
function useSaveAssistant(): (change: Partial<AssistantSettings>) => void {
  const saveSettings = useAppStore((s) => s.saveSettings)
  return (change) => {
    const settings = useAppStore.getState().settings
    void saveSettings({ ...settings, assistant: { ...settings.assistant, ...change } })
  }
}

/**
 * Settings → General, This device's assistant: the name and avatar that this device answers
 * with in conversations, on every device of the account.
 */
export function LocalAssistantSettings() {
  const { t } = useTranslation()
  const assistant = useLocalAssistant()
  const language = useAppStore((s) => s.settings.language)
  const save = useSaveAssistant()
  const pickerLabel = useId()
  return (
    <>
      <div className="owlto-assistant-card">
        <AssistantAvatar assistant={assistant} size={44} />
        <div>
          <strong>{assistant.name}</strong>
          <small>
            {assistant.name === assistant.deviceName
              ? t('assistant.thisDeviceOnly')
              : t('assistant.thisDevice', { device: assistant.deviceName })}
          </small>
        </div>
      </div>
      <SettingRow
        label={t('assistant.name')}
        htmlFor="owlto-assistant-name"
        description={t('assistant.nameHelp')}
      >
        <div className="owlto-settings-actions">
          <DraftText
            id="owlto-assistant-name"
            single
            className="router-input"
            maxLength={ASSISTANT_NAME_LIMIT}
            placeholder={assistant.deviceName}
            value={assistant.name}
            onCommit={(next) => save({ name: next || null })}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => save({ name: randomAssistantName(language, assistant.name) })}
          >
            {t('assistant.another')}
          </Button>
        </div>
      </SettingRow>
      <SettingRow
        label={t('assistant.avatar')}
        labelId={pickerLabel}
        detail={
          <div className="owlto-assistant-avatars" role="radiogroup" aria-labelledby={pickerLabel}>
            {ASSISTANT_AVATARS.map((avatar) => (
              <label className="owlto-assistant-avatar-option" key={avatar}>
                <input
                  type="radio"
                  name="owlto-assistant-avatar"
                  className="sr-only"
                  aria-label={avatarLabel(t, avatar)}
                  checked={assistant.avatar === avatar}
                  onChange={() => save({ avatar })}
                />
                <img src={assistantAvatarSrc(avatar)} alt="" />
              </label>
            ))}
          </div>
        }
      />
    </>
  )
}
