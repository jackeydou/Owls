import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DeviceEntry } from './devices'

/**
 * Asks before this Mac moves to another relay: an iPhone keeps the old relay's address until
 * it pairs again, so it names the devices and says how to bring them along. It closes once the
 * switch settled; a failure shows in the row behind it.
 */
export function RelaySwitchDialog({
  devices,
  onSwitch,
  onClose
}: {
  devices: DeviceEntry[]
  onSwitch: () => Promise<void>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [pending, setPending] = useState(false)
  const close = () => {
    if (!pending) onClose()
  }
  return (
    <Dialog
      onClose={close}
      aria-labelledby="remote-relay-switch-title"
      aria-describedby="remote-relay-switch-body"
      className="remote-relay-switch"
    >
      <h2 id="remote-relay-switch-title">{t('remote.relaySwitch.title')}</h2>
      <p id="remote-relay-switch-body">{t('remote.relaySwitch.body')}</p>
      <ul>
        {devices.map((device) => (
          <li key={device.key}>{device.name}</li>
        ))}
      </ul>
      <p>{t('remote.relaySwitch.how', { add: t('remote.add.title') })}</p>
      <footer>
        <Button size="sm" variant="ghost" disabled={pending} onClick={close}>
          {t('remote.pairCancel')}
        </Button>
        <Button
          size="sm"
          pending={pending}
          onClick={async () => {
            setPending(true)
            await onSwitch()
            onClose()
          }}
        >
          {t('remote.relaySwitch.confirm')}
        </Button>
      </footer>
    </Dialog>
  )
}
