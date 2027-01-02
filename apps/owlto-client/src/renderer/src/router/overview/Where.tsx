import { type CSSProperties, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { DeviceAvatar, useDeviceLook, useLocalDeviceLook } from '../../remote/device-look'
import { useFleetStore } from '../../remote/fleet'
import { useRemoteStore } from '../../remote/store'
import { projectHue } from '../activity'
import type { OverviewProject } from './tasks'

/** A device by its id as the Overview knows it: its owner (null is this Mac) and its link. */
export type DeviceOf = (id: string) => { owner: string | null; online: boolean }

export const hueOf = (project: OverviewProject): string =>
  project.hueOf
    ? projectHue(project.hueOf.id, project.hueOf.color)
    : 'var(--color-muted-foreground)'
export const hueStyle = (project: OverviewProject): CSSProperties =>
  ({ '--owl-c': hueOf(project) }) as CSSProperties

export function ProjectTag({ project }: { project: OverviewProject }) {
  return (
    <span className="overview-project" style={hueStyle(project)}>
      <i aria-hidden />
      <span>{project.name}</span>
    </span>
  )
}
/** The device a task runs on: its owl in its color and its name; `owner` null is this Mac. */
export function DeviceTag({ owner, online = true }: { owner: string | null; online?: boolean }) {
  const { t } = useTranslation()
  const look = useDeviceLook(owner)
  return (
    <span className="overview-device" data-offline={!online || undefined}>
      <DeviceAvatar device={look} size={14} />
      <span>{online ? look.name : t('overview.offline', { device: look.name })}</span>
    </span>
  )
}
/** Names devices outside a component per device, as a list's filter and search need. */
export function useDeviceNames(): (owner: string | null) => string {
  const local = useLocalDeviceLook().name
  const remote = useFleetStore((s) => s.remote)
  const devices = useRemoteStore((s) => s.overview?.devices)
  return useCallback(
    (owner) =>
      owner === null
        ? local
        : (remote[owner]?.assistant?.deviceName ??
          devices?.find((d) => d.deviceId === owner)?.name ??
          owner),
    [local, remote, devices]
  )
}
