import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PeerIntroduction } from '../../../shared/peers'
import type { RemoteOverview } from '../../../shared/remote'
import { UIError } from '../app/failures'
import { JustPaired, SafetyCode } from './pairing'
import { useRemoteStore } from './store'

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
    <li className="remote-request">
      <span>
        <strong>{introduction.name}</strong> {t('remote.request.introduction')}
      </span>
      <ActionButton size="sm" onAction={accept}>
        {t('remote.peers.accept')}
      </ActionButton>
      <ActionButton size="sm" variant="ghost" onAction={decline}>
        {t('remote.peers.decline')}
      </ActionButton>
    </li>
  )
}

/**
 * What waits on the user, above the list: the digits of a device that just paired, Macs on
 * the relay account asking to pair and link, and linked Macs asking to collaborate.
 */
export function DeviceRequests({
  overview,
  collaboration
}: {
  overview: RemoteOverview
  collaboration: boolean
}) {
  const { t } = useTranslation()
  const acceptPeer = useRemoteStore((s) => s.acceptPeer)
  const unlinkPeer = useRemoteStore((s) => s.unlinkPeer)
  // Kept here: accepting removes the introduction's row before the digits come back.
  const [accepted, setAccepted] = useState<{ name: string; safetyCode: string } | null>(null)
  const introductions = collaboration ? overview.peerIntroductions : []
  const asking = collaboration ? overview.peers.filter((link) => link.state === 'incoming') : []
  const count =
    Number(overview.justPaired !== null) +
    Number(accepted !== null) +
    introductions.length +
    asking.length
  if (!count) return null
  return (
    <section className="remote-requests" aria-labelledby="remote-requests">
      <h3 id="remote-requests">{t('remote.request.title', { count })}</h3>
      {overview.justPaired ? <JustPaired paired={overview.justPaired} /> : null}
      {accepted ? (
        <div className="remote-just-paired" role="status">
          <strong>{t('remote.peers.pairedWith', { name: accepted.name })}</strong>
          <SafetyCode code={accepted.safetyCode} />
          <p className="remote-safety-help">{t('remote.safetyHelpClient')}</p>
          <div className="remote-just-paired-actions">
            <Button size="sm" onClick={() => setAccepted(null)}>
              {t('remote.peers.digitsMatch')}
            </Button>
          </div>
        </div>
      ) : null}
      {introductions.length || asking.length ? (
        <ul>
          {introductions.map((introduction) => (
            <IntroductionRow
              key={introduction.id}
              introduction={introduction}
              onAccepted={setAccepted}
            />
          ))}
          {asking.map((link) => (
            <li key={link.deviceId} className="remote-request">
              <span>
                <strong>{link.name}</strong> {t('remote.request.link')}
              </span>
              <ActionButton size="sm" onAction={() => acceptPeer(link.deviceId)}>
                {t('remote.peers.accept')}
              </ActionButton>
              <ActionButton size="sm" variant="ghost" onAction={() => unlinkPeer(link.deviceId)}>
                {t('remote.peers.decline')}
              </ActionButton>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
