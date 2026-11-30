import { ActionButton } from '@renderer/components/ui/action-button'
import { type Choice, ChoiceSelect } from '@renderer/components/ui/choice-select'
import { FolderIcon, MessageStarIcon, ShieldCheckIcon } from '@renderer/components/ui/icons'
import { useTranslation } from 'react-i18next'
import type { PeerLink, PeerPermission } from '../../../shared/peers'
import type { RemoteOverview } from '../../../shared/remote'
import { SettingRow } from '../app/SettingRow'
import { useRemoteStore } from './store'

type Row = {
  deviceId: string
  name: string
  online: boolean
  link: PeerLink | null
  canLink: boolean
}

/**
 * Cross-device collaboration in Settings → Devices: every paired Mac this one connects to,
 * plus Macs that asked to link, with what each may do here. Shown only while the experiment
 * is on.
 */
export function PeerLinks({ overview }: { overview: RemoteOverview }) {
  const { t } = useTranslation()
  const rows = new Map<string, Row>()
  for (const device of overview.devices)
    rows.set(device.deviceId, {
      deviceId: device.deviceId,
      name: device.name,
      online: device.status === 'online',
      link: null,
      canLink: true
    })
  for (const link of overview.peers) {
    const row = rows.get(link.deviceId)
    rows.set(link.deviceId, {
      deviceId: link.deviceId,
      name: row?.name ?? link.name,
      online: link.online,
      link,
      canLink: row?.canLink ?? false
    })
  }
  const list = [...rows.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId)
  )
  return (
    <SettingRow
      label={t('remote.peers.title')}
      description={t('remote.peers.help')}
      detail={
        list.length ? (
          <ul className="remote-device-list">
            {list.map((row) => (
              <PeerRow key={row.deviceId} row={row} />
            ))}
          </ul>
        ) : (
          <p className="remote-peer-empty">{t('remote.peers.empty')}</p>
        )
      }
    />
  )
}

function PeerRow({ row }: { row: Row }) {
  const { t } = useTranslation()
  const linkPeer = useRemoteStore((s) => s.linkPeer)
  const acceptPeer = useRemoteStore((s) => s.acceptPeer)
  const unlinkPeer = useRemoteStore((s) => s.unlinkPeer)
  const setPermission = useRemoteStore((s) => s.setPeerPermission)
  const { link } = row
  const choices: Choice<PeerPermission>[] = [
    {
      value: 'projects',
      label: t('remote.peers.permission.projects'),
      description: t('remote.peers.permission.projectsHelp'),
      icon: FolderIcon
    },
    {
      value: 'conversation',
      label: t('remote.peers.permission.conversation'),
      description: t('remote.peers.permission.conversationHelp'),
      icon: MessageStarIcon
    },
    {
      value: 'trusted',
      label: t('remote.peers.permission.trusted'),
      description: t('remote.peers.permission.trustedHelp'),
      icon: ShieldCheckIcon
    }
  ]
  const status = !link
    ? t('remote.peers.notLinked')
    : link.state === 'outgoing'
      ? t('remote.peers.waiting')
      : link.state === 'incoming'
        ? t('remote.peers.asking')
        : t('remote.peers.linked')
  return (
    <li className="remote-device-row">
      <i
        className={`remote-status remote-status-${row.online ? 'online' : 'offline'}`}
        aria-hidden
      />
      <div>
        <strong>{row.name}</strong>
        <small>{status}</small>
      </div>
      <div className="remote-peer-actions">
        {!link && row.canLink ? (
          <ActionButton size="sm" variant="outline" onAction={() => linkPeer(row.deviceId)}>
            {t('remote.peers.link')}
          </ActionButton>
        ) : null}
        {link?.state === 'incoming' ? (
          <ActionButton size="sm" variant="default" onAction={() => acceptPeer(row.deviceId)}>
            {t('remote.peers.accept')}
          </ActionButton>
        ) : null}
        {link?.state === 'active' ? (
          <ChoiceSelect
            value={link.permission}
            choices={choices}
            onChange={(permission) => void setPermission(row.deviceId, permission)}
          />
        ) : null}
        {link ? (
          <ActionButton size="sm" variant="ghost" onAction={() => unlinkPeer(row.deviceId)}>
            {link.state === 'incoming' ? t('remote.peers.decline') : t('remote.peers.unlink')}
          </ActionButton>
        ) : null}
      </div>
    </li>
  )
}
