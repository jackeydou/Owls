import {
  ASSISTANT_COLORS,
  type AssistantColor,
  DEVICE_NAME_LIMIT,
  type DeviceSettings
} from '@owlto/sdk/shared/assistant'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { DeviceAvatar, useLocalDeviceLook } from '../remote/device-look'
import { DraftText } from './DraftText'
import { SettingRow } from './SettingRow'
import { useAppStore } from './store'

/** Saves a change to this device, keeping the rest of the settings. */
function useSaveDevice(): (change: Partial<DeviceSettings>) => void {
  const saveSettings = useAppStore((s) => s.saveSettings)
  return (change) => {
    const settings = useAppStore.getState().settings
    void saveSettings({ ...settings, device: { ...settings.device, ...change } })
  }
}

/**
 * Settings → General, This device: the name other devices and the Router know it by, and the
 * background color behind its Router owl.
 */
export function LocalDeviceSettings() {
  const { t } = useTranslation()
  const look = useLocalDeviceLook()
  const name = useAppStore((s) => s.settings.device.name)
  const save = useSaveDevice()
  const colorLabel = useId()
  return (
    <>
      <div className="owlto-device-card">
        <DeviceAvatar device={look} size={44} />
        <strong>{look.name}</strong>
      </div>
      <SettingRow
        label={t('thisDevice.name')}
        htmlFor="owlto-device-name"
        description={t('thisDevice.nameHelp')}
      >
        <DraftText
          id="owlto-device-name"
          single
          className="router-input"
          maxLength={DEVICE_NAME_LIMIT}
          placeholder={look.name}
          value={name ?? ''}
          onCommit={(next) => save({ name: next || null })}
        />
      </SettingRow>
      <SettingRow
        label={t('thisDevice.color')}
        labelId={colorLabel}
        detail={
          <div className="owlto-device-colors" role="radiogroup" aria-labelledby={colorLabel}>
            {(Object.keys(ASSISTANT_COLORS) as AssistantColor[]).map((color) => (
              <label className="owlto-device-color-option" key={color}>
                <input
                  type="radio"
                  name="owlto-device-color"
                  className="sr-only"
                  aria-label={t(`thisDevice.color.${color}`)}
                  checked={look.color === color}
                  onChange={() => save({ color })}
                />
                <span
                  className="owlto-device-swatch"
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
