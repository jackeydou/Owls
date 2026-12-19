import { ArrowLeftIcon } from '@renderer/components/ui/icons'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { AssistantAvatar, useAssistant } from './assistant'
import { useViewingStore } from './viewing'
import './viewing-device.css'

/**
 * The top of the left sidebar while the window shows another Mac, which happens when a
 * project is opened on that Mac: its name, and a way back to this one. Devices are not
 * switched from here; projects and channels already reach every device.
 */
export function ViewingDevice() {
  const { t } = useTranslation()
  const viewing = useViewingStore((s) => s.deviceId)
  const assistant = useAssistant(viewing)
  if (viewing === null) return null
  return (
    <button
      type="button"
      className="router-sidebar-item viewing-device"
      aria-label={t('remote.viewing.back', { name: assistant.deviceName })}
      onClick={() => void useAppStore.getState().viewDevice(null)}
    >
      <ArrowLeftIcon size={15} aria-hidden />
      <AssistantAvatar assistant={assistant} size={16} />
      <span>{assistant.deviceName}</span>
      <small>{t('remote.viewing.thisMac')}</small>
    </button>
  )
}
