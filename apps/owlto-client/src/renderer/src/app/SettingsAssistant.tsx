import {
  ASSISTANT_COLORS,
  ASSISTANT_NAME_LIMIT,
  ASSISTANT_OWLS,
  type AssistantColor,
  type AssistantSettings,
  randomAssistantName
} from '@owlto/sdk/shared/assistant'
import { Button } from '@renderer/components/ui/button'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { AssistantAvatar, assistantOwlSrc, useLocalAssistant } from '../remote/assistant'
import { DraftText } from './DraftText'
import { SettingRow } from './SettingRow'
import { useAppStore } from './store'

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
  const owlLabel = useId()
  const colorLabel = useId()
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
        label={t('assistant.owl')}
        labelId={owlLabel}
        detail={
          <div className="owlto-assistant-avatars" role="radiogroup" aria-labelledby={owlLabel}>
            {ASSISTANT_OWLS.map((owl) => (
              <label className="owlto-assistant-avatar-option" key={owl}>
                <input
                  type="radio"
                  name="owlto-assistant-owl"
                  className="sr-only"
                  aria-label={t(`assistant.owl.${owl}`)}
                  checked={assistant.owl === owl}
                  onChange={() => save({ owl })}
                />
                <img
                  src={assistantOwlSrc(owl)}
                  data-assistant-owl={owl}
                  alt=""
                  style={{ backgroundColor: ASSISTANT_COLORS[assistant.color] }}
                />
              </label>
            ))}
          </div>
        }
      />
      <SettingRow
        label={t('assistant.color')}
        labelId={colorLabel}
        detail={
          <div className="owlto-assistant-avatars" role="radiogroup" aria-labelledby={colorLabel}>
            {(Object.keys(ASSISTANT_COLORS) as AssistantColor[]).map((color) => (
              <label className="owlto-assistant-avatar-option" key={color}>
                <input
                  type="radio"
                  name="owlto-assistant-color"
                  className="sr-only"
                  aria-label={t(`assistant.color.${color}`)}
                  checked={assistant.color === color}
                  onChange={() => save({ color })}
                />
                <span
                  className="owlto-assistant-swatch"
                  style={{ backgroundColor: ASSISTANT_COLORS[color] }}
                />
              </label>
            ))}
          </div>
        }
      />
    </>
  )
}
