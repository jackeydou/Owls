import { relayLabel } from '@owlto/sdk/shared/relay-server'
import type { RemoteOverview } from '@owlto/sdk/shared/remote'
import { ChevronRightIcon } from '@renderer/components/ui/icons'
import { Switch } from '@renderer/components/ui/switch'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingRow } from '../app/SettingRow'
import { RelayServerRow } from './RelayServerRow'
import { RelayStatusCard } from './RelayStatusCard'
import { useRemoteStore } from './store'

/**
 * The folded bottom of the Devices page, for when something does not connect: the relay
 * switch with its connection state, which relay this Mac uses, and its addresses on the
 * network.
 */
export function ConnectionDetails({ overview }: { overview: RemoteOverview }) {
  const { t } = useTranslation()
  const setRelay = useRemoteStore((s) => s.setRelay)
  const [open, setOpen] = useState(false)
  const [switching, setSwitching] = useState(false)
  const { relay } = overview
  const relayOn = relay.enabled || relay.signInToEnable
  return (
    <section className="remote-details" data-open={open || undefined}>
      <button
        type="button"
        className="remote-details-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRightIcon size={14} className="remote-details-chevron" />
        {t('remote.details.title')}
      </button>
      {open ? (
        <div className="remote-details-body">
          <SettingRow
            label={t('remote.relayAccess')}
            description={
              relay.server.custom
                ? t('remote.relayAccessHelpCustom', { name: relayLabel(relay.server) })
                : t('remote.relayAccessHelp')
            }
            htmlFor="remote-relay"
            detail={relayOn ? <RelayStatusCard relay={relay} /> : null}
          >
            <Switch
              id="remote-relay"
              checked={relayOn}
              disabled={switching}
              onCheckedChange={(checked) => {
                setSwitching(true)
                void setRelay(checked).finally(() => setSwitching(false))
              }}
            />
          </SettingRow>
          <RelayServerRow overview={overview} />
          <SettingRow
            label={t('remote.details.addresses')}
            description={t('remote.details.addressesHelp', { port: overview.port })}
            detail={
              overview.addresses.length ? (
                <ul className="remote-details-addresses">
                  {overview.addresses.map((each) => (
                    <li key={`${each.interface}-${each.host}`}>
                      <code>{each.host}</code>
                      <span>{each.interface}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="remote-detail-help">{t('remote.noAddress')}</p>
              )
            }
          />
        </div>
      ) : null}
    </section>
  )
}
