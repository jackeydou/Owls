import {
  DEVICE_COLORS,
  DEVICE_GLYPHS,
  type DeviceColor,
  type DeviceGlyph,
  type DeviceIcon,
  type DeviceIconKind,
  defaultDeviceIcon
} from '@owlto/sdk/shared/device-icons'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { cn } from '@renderer/lib/utils'
import { type CSSProperties, type ReactNode, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { useRemoteStore } from './store'
import './device-icon.css'

/** Each glyph on the 16-unit grid the app's icons use, drawn as outlines. */
const GLYPHS: Record<DeviceGlyph, ReactNode> = {
  desktop: (
    <>
      <rect x="2" y="2.5" width="12" height="8.5" rx="1.25" />
      <path d="M6 14h4M8 11v3" />
    </>
  ),
  laptop: (
    <>
      <rect x="3" y="3.25" width="10" height="7.5" rx="1.25" />
      <path d="M1.5 12.75h13" />
    </>
  ),
  mini: (
    <>
      <rect x="2" y="5.5" width="12" height="5.5" rx="1.6" />
      <path d="M5 8.25h2" />
    </>
  ),
  imac: (
    <>
      <rect x="1.5" y="2" width="13" height="9.5" rx="1.5" />
      <path d="M1.5 9h13M6.5 14.5h3M8 11.5v3" />
    </>
  ),
  studio: (
    <>
      <rect x="2.5" y="4" width="11" height="8.5" rx="2" />
      <path d="M5 10h1.5" />
    </>
  ),
  tower: (
    <>
      <rect x="4" y="1.5" width="8" height="13" rx="1.5" />
      <path d="M6.5 4.5h3M6.5 7h3" />
    </>
  ),
  server: (
    <>
      <rect x="2" y="2.5" width="12" height="4.5" rx="1" />
      <rect x="2" y="9" width="12" height="4.5" rx="1" />
      <path d="M4.5 4.75h1M4.5 11.25h1" />
    </>
  ),
  terminal: (
    <>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
      <path d="M4.5 6.5l2 1.75-2 1.75M8 10.5h3" />
    </>
  ),
  home: (
    <>
      <path d="M2.5 7.5L8 3l5.5 4.5v6h-11z" />
      <path d="M6.5 13.5V10h3v3.5" />
    </>
  ),
  briefcase: (
    <>
      <rect x="2" y="5" width="12" height="8.5" rx="1.5" />
      <path d="M6 5V3.5h4V5M2 9h12" />
    </>
  ),
  phone: (
    <>
      <rect x="4.5" y="1.5" width="7" height="13" rx="1.75" />
      <path d="M7.25 12h1.5" />
    </>
  )
}

/** The device's color as a CSS value; each one has a light and a dark shade in device-icon.css. */
export function deviceColorVar(color: DeviceColor): string {
  return `var(--owl-device-${color})`
}

/** A device glyph in its color. Decorative unless given a label. */
export function DeviceGlyphIcon({
  icon,
  size = 16,
  label,
  muted = false,
  className
}: {
  icon: DeviceIcon
  size?: number
  label?: string
  /** Grey instead of the device's color, as for a device left out of a filter. */
  muted?: boolean
  className?: string
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={(Math.max(1, (size * 1.25) / 24) * 16) / size}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('owl-device-glyph', className)}
      style={{ color: muted ? 'var(--color-muted-foreground)' : deviceColorVar(icon.color) }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {GLYPHS[icon.glyph]}
    </svg>
  )
}

/** What the device icon hooks need to know about a device. */
export type DeviceIconTarget = {
  /** The device id; null for a Mac known only from the relay account, which keeps its default. */
  deviceId: string | null
  /** A stable key for the default color when there is no device id. */
  key: string
  kind: DeviceIconKind
}

/** The icon the user picked for a device, or its default. */
export function useDeviceIcon({ deviceId, key, kind }: DeviceIconTarget): DeviceIcon {
  const picked = useAppStore((s) => (deviceId ? s.settings.deviceIcons[deviceId] : undefined))
  const thisDevice = useRemoteStore((s) => deviceId !== null && s.overview?.deviceId === deviceId)
  return picked ?? defaultDeviceIcon(deviceId ?? key, kind, thisDevice)
}

/** Picks a glyph and a color for one device and saves them in this Mac's settings. */
export function DeviceIconDialog({
  target,
  name,
  onClose
}: {
  target: DeviceIconTarget & { deviceId: string }
  name: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const current = useDeviceIcon(target)
  const [icon, setIcon] = useState<DeviceIcon>(current)
  const save = async () => {
    const { settings, saveSettings } = useAppStore.getState()
    const saved = await saveSettings({
      ...settings,
      deviceIcons: { ...settings.deviceIcons, [target.deviceId]: icon }
    })
    if (!saved) return 'quiet' as const
    onClose()
    return 'done' as const
  }
  return (
    <Dialog onClose={onClose} aria-labelledby={titleId} className="owl-device-dialog">
      <header>
        <span
          className="owl-device-preview"
          style={{ '--owl-c': deviceColorVar(icon.color) } as CSSProperties}
        >
          <DeviceGlyphIcon icon={icon} size={26} />
        </span>
        <div>
          <h2 id={titleId}>{t('remote.icon.title', { name })}</h2>
          <p>{t('remote.icon.help')}</p>
        </div>
      </header>
      <div className="owl-device-glyphs" role="radiogroup" aria-label={t('remote.icon.glyph')}>
        {DEVICE_GLYPHS.map((glyph) => (
          // biome-ignore lint/a11y/useSemanticElements: a drawn swatch; a native radio cannot show the glyph or color.
          <button
            key={glyph}
            type="button"
            role="radio"
            aria-checked={icon.glyph === glyph}
            aria-label={t(`remote.icon.glyphs.${glyph}`)}
            style={{ '--owl-c': deviceColorVar(icon.color) } as CSSProperties}
            onClick={() => setIcon({ ...icon, glyph })}
          >
            <DeviceGlyphIcon
              icon={{ glyph, color: icon.glyph === glyph ? icon.color : 'graphite' }}
              size={20}
            />
          </button>
        ))}
      </div>
      <div className="owl-device-colors" role="radiogroup" aria-label={t('remote.icon.color')}>
        {DEVICE_COLORS.map((color) => (
          // biome-ignore lint/a11y/useSemanticElements: a drawn swatch; a native radio cannot show the glyph or color.
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={icon.color === color}
            aria-label={t(`remote.icon.colors.${color}`)}
            style={{ '--owl-c': deviceColorVar(color) } as CSSProperties}
            onClick={() => setIcon({ ...icon, color })}
          />
        ))}
      </div>
      <footer>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t('remote.icon.cancel')}
        </Button>
        <ActionButton size="sm" onAction={save}>
          {t('remote.icon.save')}
        </ActionButton>
      </footer>
    </Dialog>
  )
}
