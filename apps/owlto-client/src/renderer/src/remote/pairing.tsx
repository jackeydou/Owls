import {
  formatRemoteAddress,
  formatRemoteInvite,
  type RemoteJustPaired,
  type RemoteOverview
} from '@owlto/sdk/shared/remote'
import { ActionButton } from '@renderer/components/ui/action-button'
import {
  CopyIcon,
  GlobeIcon,
  LoaderIcon,
  NetworkIcon,
  RefreshIcon
} from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { renderSVG } from 'uqr'
import { useRemoteStore } from './store'

/** How the other device reaches this Mac: through the relay from anywhere, or on this network. */
export type PairingRoute = 'relay' | 'lan'

export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])
  return now
}

export function QrCode({ value, label }: { value: string; label: string }) {
  const svg = useMemo(() => renderSVG(value, { border: 1 }), [value])
  return (
    <div
      className="remote-qr"
      role="img"
      aria-label={label}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: uqr renders the QR code as an SVG string from the value alone.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}

/** The square a QR code would fill, holding a status or an action while there is none. */
export function QrPlaceholder({ children }: { children: ReactNode }) {
  return <div className="remote-qr remote-qr-empty">{children}</div>
}

export function SafetyCode({ code }: { code: string }) {
  const { t } = useTranslation()
  return (
    <p className="remote-safety-code">
      <span className="sr-only">{t('remote.safetyLabel')}</span>
      <code>{`${code.slice(0, 3)} ${code.slice(3)}`}</code>
    </p>
  )
}

/**
 * The device that just paired with this Mac, with the digits it should show too. `onMatch`
 * runs after the user confirms, as when a dialog closes.
 */
export function JustPaired({
  paired,
  onMatch
}: {
  paired: RemoteJustPaired
  onMatch?: () => void
}) {
  const { t } = useTranslation()
  const dismiss = useRemoteStore((s) => s.dismissJustPaired)
  const revoke = useRemoteStore((s) => s.revokeClient)
  return (
    <div className="remote-just-paired" role="status">
      <strong>{t('remote.justPaired', { name: paired.name })}</strong>
      <SafetyCode code={paired.safetyCode} />
      <p className="remote-safety-help">{t('remote.safetyHelpHost')}</p>
      <div className="remote-just-paired-actions">
        <ActionButton
          size="sm"
          onAction={async () => {
            await dismiss()
            onMatch?.()
          }}
        >
          {t('remote.safetyMatch')}
        </ActionButton>
        <ActionButton size="sm" variant="danger" onAction={() => revoke(paired.deviceId)}>
          {t('remote.safetyMismatch')}
        </ActionButton>
      </div>
    </div>
  )
}

/**
 * A pairing code for another device to use: turns remote access on and shows a code when
 * mounted, offers the relay route once the relay is on and signed in, and refreshes a code
 * shown before the relay connected so it carries a relay invite.
 */
function usePairing(overview: RemoteOverview, lanOnly = false) {
  const setAccess = useRemoteStore((s) => s.setAccess)
  const startPairing = useRemoteStore((s) => s.startPairing)
  const { pairing, relay } = overview
  const relayReady = !lanOnly && relay.enabled && relay.account.status === 'signed-in'
  const [picked, setPicked] = useState<PairingRoute>(() => (relayReady ? 'relay' : 'lan'))
  const route: PairingRoute = relayReady ? picked : 'lan'
  const [address, setAddress] = useState<string | null>(null)
  const now = useNow(pairing !== null)
  const addresses = overview.addresses.map((each) => ({
    ...each,
    value: formatRemoteAddress({ host: each.host, port: overview.port })
  }))
  const shownAddress =
    addresses.find((each) => each.value === address)?.value ?? addresses[0]?.value ?? null

  // Showing a code means pairing now: turn access on and ask for one.
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void (async () => {
      if (!useRemoteStore.getState().overview?.listening) await setAccess(true)
      const state = useRemoteStore.getState().overview
      if (state?.listening && !state.pairing) await startPairing()
    })()
  }, [setAccess, startPairing])

  const relayOnline = relay.state === 'online'
  const needsInvite = route === 'relay' && relayOnline && pairing !== null && !pairing.invite
  useEffect(() => {
    if (needsInvite) void startPairing()
  }, [needsInvite, startPairing])

  const lanInvite =
    pairing?.key && shownAddress
      ? formatRemoteInvite({ host: shownAddress, code: pairing.code, key: pairing.key })
      : null
  const invite = route === 'relay' ? (pairing?.invite ?? null) : lanInvite
  const left = pairing ? Math.max(0, Math.round((Date.parse(pairing.expiresAt) - now) / 1000)) : 0
  const ready =
    overview.listening &&
    pairing !== null &&
    invite !== null &&
    !(route === 'relay' && !relayOnline)
  return {
    route,
    setRoute: setPicked,
    relayReady,
    relayOnline,
    addresses,
    shownAddress,
    setAddress,
    invite,
    lanInvite,
    ready,
    expiresIn: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`,
    shortCode: pairing ? `${pairing.code.slice(0, 4)}-${pairing.code.slice(4)}` : null,
    relayCode: pairing?.relayCode ?? null,
    startPairing
  }
}

type Pairing = ReturnType<typeof usePairing>

/** Why there is no code to show yet, in the square the code goes in. */
function PendingCode({ overview, pairing }: { overview: RemoteOverview; pairing: Pairing }) {
  const { t } = useTranslation()
  if (!overview.listening)
    return (
      <QrPlaceholder>
        {overview.listenError ?? <LoaderIcon className="animate-spin" />}
      </QrPlaceholder>
    )
  if (!overview.pairing)
    return (
      <QrPlaceholder>
        <ActionButton size="sm" variant="outline" onAction={pairing.startPairing}>
          {t('remote.wizard.newCode')}
        </ActionButton>
      </QrPlaceholder>
    )
  if (pairing.route === 'relay' && !pairing.relayOnline)
    return (
      <QrPlaceholder>
        <LoaderIcon className="animate-spin" />
        {t('remote.relay.connecting')}
      </QrPlaceholder>
    )
  if (pairing.route === 'lan' && !pairing.lanInvite)
    return <QrPlaceholder>{t('remote.noAddress')}</QrPlaceholder>
  return (
    <QrPlaceholder>
      <LoaderIcon className="animate-spin" />
    </QrPlaceholder>
  )
}

function CodeExpiry({ pairing }: { pairing: Pairing }) {
  const { t } = useTranslation()
  return (
    <div className="remote-step-qr-meta">
      <span>{t('remote.pairExpires', { time: pairing.expiresIn })}</span>
      <ActionButton size="sm" variant="ghost" onAction={pairing.startPairing}>
        <RefreshIcon />
        {t('remote.wizard.regenerate')}
      </ActionButton>
    </div>
  )
}

/** Which of this Mac's addresses the code goes with, recommended ones (Wi-Fi, Tailscale) first. */
function AddressSelect({ pairing, id }: { pairing: Pairing; id: string }) {
  const { t } = useTranslation()
  if (pairing.addresses.length === 0) return null
  const recommended = pairing.addresses.filter((each) => each.recommended)
  const others = pairing.addresses.filter((each) => !each.recommended)
  return (
    <div className="remote-network">
      <label htmlFor={id}>{t('remote.wizard.network')}</label>
      <Select
        id={id}
        value={pairing.shownAddress ?? ''}
        onChange={(event) => pairing.setAddress(event.target.value)}
      >
        {recommended.length > 0 ? (
          <optgroup label={t('remote.wizard.networkRecommended')}>
            {recommended.map((each) => (
              <option key={each.value} value={each.value}>
                {`${each.value} · ${each.interface}`}
              </option>
            ))}
          </optgroup>
        ) : null}
        {others.length > 0 ? (
          <optgroup label={t('remote.wizard.networkOther')}>
            {others.map((each) => (
              <option key={each.value} value={each.value}>
                {`${each.value} · ${each.interface}`}
              </option>
            ))}
          </optgroup>
        ) : null}
      </Select>
      <span className="remote-network-help">{t('remote.wizard.networkHelp')}</span>
    </div>
  )
}

/** Relay or same network, and on the same network which of this Mac's addresses. */
function RouteChoice({ pairing }: { pairing: Pairing }) {
  const { t } = useTranslation()
  return (
    <div className="remote-step-actions">
      {pairing.relayReady ? (
        <div className="remote-routes" role="radiogroup" aria-label={t('remote.wizard.routeLabel')}>
          {(['relay', 'lan'] as const).map((value) => (
            <label
              key={value}
              className="remote-route"
              data-checked={pairing.route === value || undefined}
            >
              <input
                type="radio"
                name="remote-route"
                value={value}
                checked={pairing.route === value}
                onChange={() => pairing.setRoute(value)}
              />
              <span className="remote-route-icon">
                {value === 'relay' ? <GlobeIcon size={18} /> : <NetworkIcon size={18} />}
              </span>
              <span className="remote-route-text">
                <strong>{t(`remote.wizard.route.${value}`)}</strong>
                <small>{t(`remote.wizard.route.${value}Help`)}</small>
              </span>
            </label>
          ))}
        </div>
      ) : (
        <p className="remote-route-hint">
          <NetworkIcon size={16} />
          <span>{t('remote.wizard.lanOnly')}</span>
        </p>
      )}
      {pairing.route === 'lan' ? <AddressSelect pairing={pairing} id="remote-network" /> : null}
    </div>
  )
}

function CopyButton({
  text,
  label,
  primary = false
}: {
  text: string
  label: string
  primary?: boolean
}) {
  const { t } = useTranslation()
  return (
    <ActionButton
      size="sm"
      variant={primary ? 'default' : 'ghost'}
      doneLabel={t('remote.inviteCopied')}
      onAction={async () => {
        await navigator.clipboard.writeText(text)
        return 'done'
      }}
    >
      <CopyIcon />
      {label}
    </ActionButton>
  )
}

/** The phone's code: a QR code to scan, with what to type in the app when it can't. */
export function PhonePairingCode({ overview }: { overview: RemoteOverview }) {
  const { t } = useTranslation()
  const pairing = usePairing(overview)
  const typed = pairing.route === 'relay' ? pairing.relayCode : pairing.shortCode
  return (
    <>
      <div className="remote-step-body">
        <div className="remote-step-qr">
          {pairing.ready && pairing.invite ? (
            <QrCode value={pairing.invite} label={t('remote.qrLabel')} />
          ) : (
            <PendingCode overview={overview} pairing={pairing} />
          )}
          {pairing.ready ? <CodeExpiry pairing={pairing} /> : null}
        </div>
        <RouteChoice pairing={pairing} />
      </div>
      {typed && pairing.ready ? (
        <div className="remote-cant-scan">
          <span>{t('remote.wizard.cantScan')}</span>
          {pairing.route === 'lan' && pairing.shownAddress ? (
            <code>{pairing.shownAddress}</code>
          ) : null}
          <code>{typed}</code>
          <CopyButton text={typed} label={t('remote.wizard.copyCode')} />
        </div>
      ) : null}
    </>
  )
}

/**
 * This Mac's code for a Mac on the same network or Tailscale: the short code with the address
 * it goes with, and a same-network invite link that carries both. Never a relay route: Macs
 * reach each other through the relay only on one account, and those pair on their own.
 */
export function LanCode({ overview }: { overview: RemoteOverview }) {
  const { t } = useTranslation()
  const pairing = usePairing(overview, true)
  return (
    <div className="remote-lan-code">
      {pairing.ready && pairing.shortCode && pairing.lanInvite ? (
        <>
          <div className="remote-lan-code-row">
            <code>{pairing.shortCode}</code>
            <CopyButton text={pairing.lanInvite} label={t('remote.lan.copyInvite')} primary />
          </div>
          <CodeExpiry pairing={pairing} />
        </>
      ) : (
        <PendingCode overview={overview} pairing={pairing} />
      )}
      <AddressSelect pairing={pairing} id="remote-lan-address" />
    </div>
  )
}
