import {
  ASSISTANT_NAME_LIMIT,
  type AssistantSettings,
  randomAssistantName
} from '@owlto/sdk/shared/assistant'
import { Button } from '@renderer/components/ui/button'
import { useTranslation } from 'react-i18next'
import { AssistantAvatar, useLocalAssistant } from '../remote/assistant'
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
 * Settings → General, This device's assistant: the name that this device answers with in
 * conversations, on every device of the account. Its avatar comes from the device itself.
 */
export function LocalAssistantSettings() {
  const { t } = useTranslation()
  const assistant = useLocalAssistant()
  const language = useAppStore((s) => s.settings.language)
  const save = useSaveAssistant()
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
    </>
  )
}
