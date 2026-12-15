import type { RemoteOverview } from '@owlto/sdk/shared/remote'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon
} from '@renderer/components/ui/icons'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PhoneShowcase } from './PhoneShowcase'
import { JustPaired, PhonePairingCode, QrCode, QrPlaceholder } from './pairing'

/**
 * Where the phone app installs from. The App Store listing does not exist yet, so this is
 * the website's page for it, which can point at TestFlight or the listing once there is one.
 */
export const OWLTO_IOS_INSTALL_URL = 'https://owlto.dev/ios/'

type Step = 'install' | 'pair' | 'check'
type Platform = 'ios' | 'android'
const STEPS: readonly Step[] = ['install', 'pair', 'check']

/** Where the user is among the three steps; earlier ones show as done. */
function StepList({ current }: { current: Step }) {
  const { t } = useTranslation()
  const at = STEPS.indexOf(current)
  return (
    <ol className="remote-steps" aria-label={t('remote.wizard.stepsLabel')}>
      {STEPS.map((step, index) => (
        <li
          key={step}
          data-state={index < at ? 'done' : index === at ? 'current' : 'next'}
          aria-current={index === at ? 'step' : undefined}
        >
          <span>{index < at ? <CheckIcon size={12} /> : index + 1}</span>
          {t(`remote.wizard.stepName.${step}`)}
        </li>
      ))}
    </ol>
  )
}

function StepHead({ title, help }: { title: string; help: string }) {
  return (
    <header className="remote-step-head">
      <h3>{title}</h3>
      <p>{help}</p>
    </header>
  )
}

/** Step 1: get Owlto on the phone. Only iOS for now; Android says it is coming. */
function InstallStep({ onContinue }: { onContinue: () => void }) {
  const { t } = useTranslation()
  const [platform, setPlatform] = useState<Platform>('ios')
  return (
    <>
      <StepHead title={t('remote.wizard.installTitle')} help={t('remote.wizard.installHelp')} />
      <div className="remote-tabs" role="tablist" aria-label={t('remote.wizard.platform')}>
        {(['ios', 'android'] as const).map((each) => (
          <button
            key={each}
            type="button"
            role="tab"
            aria-selected={platform === each}
            className="remote-tab"
            onClick={() => setPlatform(each)}
          >
            {t(`remote.wizard.platform.${each}`)}
          </button>
        ))}
      </div>
      {platform === 'ios' ? (
        <div className="remote-step-body">
          <QrCode value={OWLTO_IOS_INSTALL_URL} label={t('remote.wizard.installQr')} />
          <div className="remote-step-actions">
            <p>{t('remote.wizard.installScan')}</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => window.open(OWLTO_IOS_INSTALL_URL, '_blank')}
            >
              <ExternalLinkIcon />
              {t('remote.wizard.openAppStore')}
            </Button>
            <ActionButton
              size="sm"
              variant="ghost"
              doneLabel={t('remote.inviteCopied')}
              onAction={async () => {
                await navigator.clipboard.writeText(OWLTO_IOS_INSTALL_URL)
                return 'done'
              }}
            >
              <CopyIcon />
              {t('remote.wizard.copyInstallLink')}
            </ActionButton>
          </div>
        </div>
      ) : (
        <div className="remote-step-body">
          <QrPlaceholder>{t('remote.wizard.androidSoon')}</QrPlaceholder>
          <div className="remote-step-actions">
            <p>{t('remote.wizard.androidHelp')}</p>
          </div>
        </div>
      )}
      <footer className="remote-step-foot">
        <Button size="sm" variant="ghost" onClick={onContinue}>
          {t('remote.wizard.haveApp')}
        </Button>
        <Button size="sm" onClick={onContinue}>
          {t('remote.wizard.continue')}
          <ArrowRightIcon />
        </Button>
      </footer>
    </>
  )
}

/**
 * Pair an iPhone with this Mac: install the app, scan a code, then compare the digits both
 * show. The third step appears on its own once a device pairs; `onDone` runs when they match.
 */
export function PairWizard({
  overview,
  startAt = 'install',
  onDone
}: {
  overview: RemoteOverview
  startAt?: 'install' | 'pair'
  onDone: () => void
}) {
  const { t } = useTranslation()
  const [picked, setPicked] = useState<'install' | 'pair'>(startAt)
  const step: Step = overview.justPaired ? 'check' : picked
  return (
    <div className="remote-wizard">
      <div className="remote-wizard-steps">
        <StepList current={step} />
        {step === 'install' ? <InstallStep onContinue={() => setPicked('pair')} /> : null}
        {step === 'pair' ? (
          <>
            <StepHead title={t('remote.wizard.pairTitle')} help={t('remote.wizard.pairHelp')} />
            <PhonePairingCode overview={overview} />
            <footer className="remote-step-foot">
              <Button size="sm" variant="ghost" onClick={() => setPicked('install')}>
                <ArrowLeftIcon />
                {t('remote.wizard.back')}
              </Button>
            </footer>
          </>
        ) : null}
        {step === 'check' && overview.justPaired ? (
          <JustPaired paired={overview.justPaired} onMatch={onDone} />
        ) : null}
      </div>
      <PhoneShowcase pairing={step !== 'install'} />
    </div>
  )
}
