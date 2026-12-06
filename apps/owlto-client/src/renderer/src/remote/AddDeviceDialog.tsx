import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { XIcon } from '@renderer/components/ui/icons'
import { SegmentedControl } from '@renderer/components/ui/segmented-control'
import { type FormEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Failure } from '../../../shared/app'
import {
  parseRelayCode,
  parseRemoteInvite,
  type RemoteOverview,
  type RemotePair,
  type RemotePaired,
  remotePairSchema
} from '../../../shared/remote'
import { failureMessage } from '../app/failures'
import { PairWizard } from './PairWizard'
import { JustPaired, MacInvite, SafetyCode } from './pairing'
import { useRemoteStore } from './store'

export type AddDeviceStart = 'phone' | 'phone-code' | 'mac-use' | 'mac-allow'
type Kind = 'phone' | 'mac'
type Direction = 'use' | 'allow'

/**
 * Pairs with another Mac from what its Add device shows: the invite link it copies (same
 * network or relay), or its long code (`K7Q2-ABCD-EFGH`), which the relay looks up. Can link
 * the two Routers right after, while the collaboration experiment is on.
 */
function UseMacForm({ collaboration }: { collaboration: boolean }) {
  const { t } = useTranslation()
  const pair = useRemoteStore((s) => s.pair)
  const linkPeer = useRemoteStore((s) => s.linkPeer)
  const [text, setText] = useState('')
  const [link, setLink] = useState(true)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [paired, setPaired] = useState<RemotePaired | null>(null)
  const value = text.trim()
  const input: RemotePair | null = parseRemoteInvite(value)
    ? { invite: value }
    : parseRelayCode(value)
      ? { relayCode: value }
      : null
  const valid = input !== null && remotePairSchema.safeParse(input).success
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!input || !valid || pending) return
    setPending(true)
    setFailure(null)
    setPaired(null)
    const result = await pair(input)
    if ('failure' in result) {
      setPending(false)
      setFailure(result.failure)
      return
    }
    if (collaboration && link) await linkPeer(result.paired.deviceId)
    setPending(false)
    setPaired(result.paired)
    setText('')
  }
  return (
    <form className="remote-add" onSubmit={(event) => void submit(event)}>
      <label htmlFor="remote-add-input">{t('remote.addHelp')}</label>
      <div className="remote-add-field">
        <input
          id="remote-add-input"
          className="router-input"
          placeholder={t('remote.addInputPlaceholder')}
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" size="sm" disabled={!valid} pending={pending}>
          {t('remote.addSubmit')}
        </Button>
      </div>
      {collaboration ? (
        <label className="remote-add-link">
          <input
            type="checkbox"
            checked={link}
            onChange={(event) => setLink(event.target.checked)}
          />
          {t('remote.addLink')}
        </label>
      ) : null}
      {failure ? (
        <p className="remote-error" role="alert">
          {failureMessage(failure)}
        </p>
      ) : null}
      {paired ? (
        <div className="remote-just-paired" role="status">
          <strong>{t('remote.pairedWith', { name: paired.name })}</strong>
          <SafetyCode code={paired.safetyCode} />
          <p className="remote-safety-help">{t('remote.safetyHelpClient')}</p>
        </div>
      ) : null}
    </form>
  )
}

/** Another Mac: which way the pairing goes, since each direction starts on a different Mac. */
function MacPairing({
  overview,
  collaboration,
  direction,
  onDirection,
  onDone
}: {
  overview: RemoteOverview
  collaboration: boolean
  direction: Direction
  onDirection: (direction: Direction) => void
  onDone: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="remote-mac-pairing">
      <div className="remote-routes" role="radiogroup" aria-label={t('remote.add.directionLabel')}>
        {(['use', 'allow'] as const).map((value) => (
          <label
            key={value}
            className="remote-route"
            data-checked={direction === value || undefined}
          >
            <input
              type="radio"
              name="remote-direction"
              value={value}
              checked={direction === value}
              onChange={() => onDirection(value)}
            />
            <span className="remote-route-text">
              <strong>{t(`remote.add.direction.${value}`)}</strong>
              <small>{t(`remote.add.direction.${value}Help`)}</small>
            </span>
          </label>
        ))}
      </div>
      {direction === 'use' ? <UseMacForm collaboration={collaboration} /> : null}
      {direction === 'allow' ? (
        overview.justPaired ? (
          <JustPaired paired={overview.justPaired} onMatch={onDone} />
        ) : (
          <>
            <p className="remote-mac-pairing-help">{t('remote.add.allowSteps')}</p>
            <MacInvite overview={overview} />
          </>
        )
      ) : null}
      <p className="remote-mac-pairing-help">{t('remote.add.bothWays')}</p>
    </div>
  )
}

/** Settings → Devices → Add device: an iPhone in three steps, or another Mac either way. */
export function AddDeviceDialog({
  overview,
  start,
  collaboration,
  onClose
}: {
  overview: RemoteOverview
  start: AddDeviceStart
  collaboration: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [kind, setKind] = useState<Kind>(start.startsWith('mac') ? 'mac' : 'phone')
  const [direction, setDirection] = useState<Direction>(start === 'mac-allow' ? 'allow' : 'use')
  return (
    <Dialog
      onClose={onClose}
      aria-labelledby="remote-add-title"
      className="remote-add-dialog w-[min(980px,calc(100vw-48px))] max-h-[calc(100vh-48px)] overflow-y-auto p-6"
    >
      <div className="remote-add-head">
        <h2 id="remote-add-title">{t('remote.add.title')}</h2>
        <SegmentedControl
          value={kind}
          label={t('remote.add.kindLabel')}
          options={[
            { value: 'phone', label: t('remote.add.kind.phone') },
            { value: 'mac', label: t('remote.add.kind.mac') }
          ]}
          onValueChange={setKind}
        />
        <Button size="icon" variant="ghost" aria-label={t('remote.add.close')} onClick={onClose}>
          <XIcon size={16} />
        </Button>
      </div>
      {kind === 'phone' ? (
        <PairWizard
          overview={overview}
          startAt={start === 'phone-code' ? 'pair' : 'install'}
          onDone={onClose}
        />
      ) : (
        <MacPairing
          overview={overview}
          collaboration={collaboration}
          direction={direction}
          onDirection={setDirection}
          onDone={onClose}
        />
      )}
    </Dialog>
  )
}
