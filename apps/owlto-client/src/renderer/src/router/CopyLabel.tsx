import { useTranslation } from 'react-i18next'
import { AssistantAvatar, useAssistant } from '../remote/assistant'

/** Heads a run of messages that ran on another device's copy of the channel. */
export function CopyLabel({ owner }: { owner: string | null }) {
  const { t } = useTranslation()
  const assistant = useAssistant(owner)
  return (
    <div className="router-copy-label">
      <AssistantAvatar assistant={assistant} size={14} />
      <span>{t('channels.ranOn', { device: assistant.deviceName })}</span>
    </div>
  )
}
