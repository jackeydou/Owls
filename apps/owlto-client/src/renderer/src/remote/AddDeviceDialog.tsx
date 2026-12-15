import type { Failure } from '@owlto/sdk/shared/app'
import {
  parseRemoteInvite,
  type RemoteMacPair,
  type RemoteOverview,
  type RemotePaired,
  remoteMacPairSchema
} from '@owlto/sdk/shared/remote'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  LaptopIcon,
  SmartphoneIcon,
  XIcon
} from '@renderer/components/ui/icons'
import { type FormEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { failureMessage } from '../app/failures'
import { PairWizard } from './PairWizard'
import { JustPaired, LanCode, SafetyCode } from './pairing'
import { useRemoteStore } from './store'

export type AddDeviceStart = 'choose' | 'phone' | 'phone-code' | 'mac'

/** What the other Mac's fields hold: a pasted same-network invite, or its address and code. */
function pairInput(address: string, code: string): RemoteMacPair | null {
  const text = address.trim()
  const input: RemoteMacPair = parseRemoteInvite(text)
    ? { invite: text }
    : { address: text, code: code.trim() }
  return remoteMacPairSchema.safeParse(input).success ? input : null
}

/** The digits this Mac shows after pairing by the other Mac's code, to compare with it. */
function PairedHere({ paired, onDone }: { paired: RemotePaired; onDone: () => void }) {
  const { t } = useTranslation()
  const forget = useRemoteStore((s) => s.forgetDevice)
  return (
    <div className="remote-just-paired" role="status">
      <strong>{t('remote.pairedWith', { name: paired.name })}</strong>
      <SafetyCode code={paired.safetyCode} />
      <p className="remote-safety-help">{t('remote.safetyHelpClient')}</p>
      <div className="remote-just-paired-actions">
        <Button size="sm" onClick={onDone}>
          {t('remote.safetyMatch')}
        </Button>
        <ActionButton
          size="sm"
          variant="danger"
          onAction={async () => {
            const uses =
              useRemoteStore
                .getState()
                .overview?.clients.some((client) => client.deviceId === paired.deviceId) ?? false
            await forget({ deviceId: paired.deviceId, used: true, uses })
            onDone()
            return 'quiet'
          }}
        >
          {t('remote.safetyMismatch')}
        </ActionButton>
      </div>
    </div>
  )
}

/** Types the other Mac's address and code, or pastes the invite link it copied. */
function OtherMacForm({ onPaired }: { onPaired: (paired: RemotePaired) => void }) {
  const { t } = useTranslation()
  const pair = useRemoteStore((s) => s.pair)
  const [address, setAddress] = useState('')
  const [code, setCode] = useState('')
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const input = pairInput(address, code)
  const invite = parseRemoteInvite(address.trim()) !== null
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!input || pending) return
    setPending(true)
    setFailure(null)
    const result = await pair(input)
    setPending(false)
    if ('failure' in result) setFailure(result.failure)
    else onPaired(result.paired)
  }
  return (
    <form className="remote-lan-form" onSubmit={(event) => void submit(event)}>
      <div className="remote-lan-fields">
        <input
          className="router-input"
          aria-label={t('remote.lan.addressLabel')}
          placeholder={t('remote.lan.addressPlaceholder')}
          autoComplete="off"
          spellCheck={false}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
        />
        {invite ? null : (
          <input
            className="router-input"
            aria-label={t('remote.lan.codeLabel')}
            placeholder="ABCD-EFGH"
            autoComplete="off"
            spellCheck={false}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        )}
        <Button type="submit" size="sm" disabled={!input} pending={pending}>
          {t('remote.lan.pair')}
        </Button>
      </div>
      {failure ? (
        <p className="remote-error" role="alert">
          {failureMessage(failure)}
        </p>
      ) : null}
    </form>
  )
}

/**
 * Pairing with a Mac on the same network or Tailscale, from either side: this Mac's code for
 * the other to type, or the other's code typed here. One side is enough: the two pair both
 * ways, and the safety digits show on both.
 */
function PairMac({ overview, onDone }: { overview: RemoteOverview; onDone: () => void }) {
  const { t } = useTranslation()
  const [paired, setPaired] = useState<RemotePaired | null>(null)
  if (paired) return <PairedHere paired={paired} onDone={onDone} />
  if (overview.justPaired) return <JustPaired paired={overview.justPaired} onMatch={onDone} />
  return (
    <div className="remote-pair-mac">
      <section>
        <h3>{t('remote.lan.thisTitle')}</h3>
        <LanCode overview={overview} />
        <p className="remote-pair-mac-help">{t('remote.lan.thisHelp')}</p>
      </section>
      <div className="remote-pair-mac-or">{t('remote.lan.or')}</div>
      <section>
        <h3>{t('remote.lan.otherTitle')}</h3>
        <OtherMacForm onPaired={setPaired} />
        <p className="remote-pair-mac-help">{t('remote.lan.otherHelp')}</p>
      </section>
    </div>
  )
}

/** The first step: an iPhone, or a Mac on the same network. Account Macs need no adding. */
function Choose({ onPick }: { onPick: (start: 'phone' | 'mac') => void }) {
  const { t } = useTranslation()
  const options = [
    { value: 'phone', icon: SmartphoneIcon },
    { value: 'mac', icon: LaptopIcon }
  ] as const
  return (
    <div className="remote-add-choose">
      <p className="remote-add-note">{t('remote.add.accountNote')}</p>
      {options.map(({ value, icon: Icon }) => (
        <button
          key={value}
          type="button"
          className="remote-add-option"
          onClick={() => onPick(value)}
        >
          <span className="remote-device-icon">
            <Icon size={16} />
          </span>
          <span className="remote-add-option-text">
            <strong>{t(`remote.add.option.${value}`)}</strong>
            <small>{t(`remote.add.option.${value}Help`)}</small>
          </span>
          <ChevronRightIcon size={16} />
        </button>
      ))}
      <p className="remote-add-note">{t('remote.add.afterNote')}</p>
    </div>
  )
}

/** Settings → Devices → Add device: an iPhone by QR code, or a Mac on the same network. */
export function AddDeviceDialog({
  overview,
  start,
  onClose
}: {
  overview: RemoteOverview
  start: AddDeviceStart
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [step, setStep] = useState<AddDeviceStart>(start)
  const wide = step === 'phone' || step === 'phone-code'
  const title =
    step === 'mac'
      ? t('remote.lan.title')
      : wide
        ? t('remote.add.option.phone')
        : t('remote.add.title')
  return (
    <Dialog
      onClose={onClose}
      aria-labelledby="remote-add-title"
      className={
        wide
          ? 'remote-add-dialog w-[min(980px,calc(100vw-48px))] max-h-[calc(100vh-48px)] overflow-y-auto p-6'
          : 'remote-add-dialog w-[min(560px,calc(100vw-48px))] max-h-[calc(100vh-48px)] overflow-y-auto p-6'
      }
    >
      <div className="remote-add-head">
        {step === 'choose' ? null : (
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('remote.wizard.back')}
            onClick={() => setStep('choose')}
          >
            <ArrowLeftIcon size={16} />
          </Button>
        )}
        <h2 id="remote-add-title">{title}</h2>
        <Button size="icon" variant="ghost" aria-label={t('remote.add.close')} onClick={onClose}>
          <XIcon size={16} />
        </Button>
      </div>
      {step === 'choose' ? <Choose onPick={setStep} /> : null}
      {wide ? (
        <PairWizard
          overview={overview}
          startAt={step === 'phone-code' ? 'pair' : 'install'}
          onDone={onClose}
        />
      ) : null}
      {step === 'mac' ? <PairMac overview={overview} onDone={onClose} /> : null}
    </Dialog>
  )
}
