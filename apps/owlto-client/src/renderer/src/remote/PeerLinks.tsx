import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { type Choice, ChoiceSelect } from '@renderer/components/ui/choice-select'
import { FolderIcon, MessageStarIcon, ShieldCheckIcon } from '@renderer/components/ui/icons'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PeerIntroduction, PeerLink, PeerPermission } from '../../../shared/peers'
import type { RemoteOverview, RemoteRelayMac } from '../../../shared/remote'
import { UIError } from '../app/failures'
import { SettingRow } from '../app/SettingRow'
import { SafetyCode } from './PairWizard'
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
  // Kept here: accepting removes the introduction's row before the digits come back.
  const [accepted, setAccepted] = useState<{ name: string; safetyCode: string } | null>(null)
  const signedIn = overview.relay.enabled && overview.relay.account.status === 'signed-in'
  const known = new Set(
    [...overview.devices.map((d) => d.mailbox), ...overview.peers.map((p) => p.mailbox)].flatMap(
      (mailbox) => (mailbox ? [mailbox] : [])
    )
  )
  return (
    <SettingRow
      label={t('remote.peers.title')}
      description={t('remote.peers.help')}
      detail={
        <>
          {accepted ? (
            <div className="remote-peer-accepted">
              <strong>{t('remote.peers.pairedWith', { name: accepted.name })}</strong>
              <SafetyCode code={accepted.safetyCode} />
              <small>{t('remote.safetyHelpClient')}</small>
              <Button size="sm" variant="outline" onClick={() => setAccepted(null)}>
                {t('remote.peers.digitsMatch')}
              </Button>
            </div>
          ) : null}
          {overview.peerIntroductions.length ? (
            <ul className="remote-device-list">
              {overview.peerIntroductions.map((introduction) => (
                <IntroductionRow
                  key={introduction.id}
                  introduction={introduction}
                  onAccepted={setAccepted}
                />
              ))}
            </ul>
          ) : null}
          {list.length ? (
            <ul className="remote-device-list">
              {list.map((row) => (
                <PeerRow key={row.deviceId} row={row} />
              ))}
            </ul>
          ) : null}
          {signedIn ? <AccountMacs known={known} /> : null}
          {!list.length && !overview.peerIntroductions.length && !signedIn ? (
            <p className="remote-peer-empty">{t('remote.peers.empty')}</p>
          ) : null}
        </>
      }
    />
  )
}

/**
 * The relay account's other Macs this one is not paired with: linking one leaves it an
 * invite on the relay, so it pairs and links when the user accepts there.
 */
function AccountMacs({ known }: { known: Set<string> }) {
  const { t } = useTranslation()
  const macs = useRemoteStore((s) => s.relayMacs)
  const load = useRemoteStore((s) => s.loadRelayMacs)
  useEffect(() => {
    void load()
  }, [load])
  const others = (macs ?? []).filter((mac) => !mac.thisMac && !known.has(mac.mailbox))
  if (!others.length) return null
  return (
    <>
      <p className="remote-relay-macs-label">{t('remote.peers.accountMacs')}</p>
      <ul className="remote-device-list">
        {others.map((mac) => (
          <AccountMacRow key={mac.mailbox} mac={mac} />
        ))}
      </ul>
    </>
  )
}

function AccountMacRow({ mac }: { mac: RemoteRelayMac }) {
  const { t } = useTranslation()
  const [asked, setAsked] = useState(false)
  const introduce = async () => {
    const reply = await window.owlto.remote.introducePeer(mac.mailbox)
    if (!reply.ok) throw new UIError(reply.error)
    setAsked(true)
    return 'done' as const
  }
  return (
    <li className="remote-device-row">
      <i
        className={`remote-status remote-status-${mac.online ? 'online' : 'offline'}`}
        aria-hidden
      />
      <div>
        <strong>{mac.name || t('remote.account.unnamedMac')}</strong>
        <small>{asked ? t('remote.peers.introduced') : t('remote.peers.onAccount')}</small>
      </div>
      <div className="remote-peer-actions">
        <ActionButton
          size="sm"
          variant="outline"
          disabled={!mac.online}
          onAction={introduce}
          doneLabel={t('remote.peers.askedLabel')}
        >
          {t('remote.peers.link')}
        </ActionButton>
      </div>
    </li>
  )
}

/** Another Mac on the account asked to link: accepting pairs and links, then shows the digits. */
function IntroductionRow({
  introduction,
  onAccepted
}: {
  introduction: PeerIntroduction
  onAccepted: (paired: { name: string; safetyCode: string }) => void
}) {
  const { t } = useTranslation()
  const accept = async () => {
    const reply = await window.owlto.remote.acceptPeerIntroduction(introduction.id)
    if (!reply.ok) throw new UIError(reply.error)
    onAccepted(reply.value)
    return 'quiet' as const
  }
  const decline = async () => {
    const reply = await window.owlto.remote.declinePeerIntroduction(introduction.id)
    if (!reply.ok) throw new UIError(reply.error)
    return 'quiet' as const
  }
  return (
    <li className="remote-device-row">
      <i className="remote-status remote-status-online" aria-hidden />
      <div>
        <strong>{introduction.name}</strong>
        <small>{t('remote.peers.asking')}</small>
      </div>
      <div className="remote-peer-actions">
        <ActionButton size="sm" variant="default" onAction={accept}>
          {t('remote.peers.accept')}
        </ActionButton>
        <ActionButton size="sm" variant="ghost" onAction={decline}>
          {t('remote.peers.decline')}
        </ActionButton>
      </div>
    </li>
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
