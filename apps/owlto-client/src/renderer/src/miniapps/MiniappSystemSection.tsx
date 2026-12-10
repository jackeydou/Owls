import { ActionButton } from '@renderer/components/ui/action-button'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import {
  MINIAPP_SYSTEM_CAPABILITIES,
  type MiniappCapability,
  type MiniappDetail,
  type MiniappMacAccess
} from '../../../shared/miniapps'

/** The macOS setting each system capability needs. */
const NEEDS: Record<(typeof MINIAPP_SYSTEM_CAPABILITIES)[number], MiniappMacAccess> = {
  selection: 'accessibility',
  insert: 'accessibility',
  screen: 'screen'
}

/**
 * The system capabilities the app declares, whether the user allowed each, and whether macOS
 * gives Owlto the access they need, with a way to that setting. Hidden when the app declares
 * none.
 */
export function SystemSection({
  detail,
  onRevoke
}: {
  detail: MiniappDetail
  onRevoke: (capability: MiniappCapability) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const id = useId()
  const declared = MINIAPP_SYSTEM_CAPABILITIES.filter(
    (capability) => detail.manifest?.permissions.includes(capability) ?? false
  )
  if (declared.length === 0) return null
  const needed = [...new Set(declared.map((capability) => NEEDS[capability]))].sort()
  return (
    <section className="miniapp-settings-section" aria-labelledby={`${id}-system`}>
      <h3 id={`${id}-system`}>{t('miniapps.settings.system')}</h3>
      <p className="miniapp-settings-note">{t('miniapps.settings.systemNote')}</p>
      {declared.map((capability) => {
        const allowed = detail.granted.includes(capability)
        return (
          <div className="miniapp-settings-line" key={capability}>
            <span>
              {t(`miniapps.settings.system.${capability}`)}
              {' · '}
              {allowed ? t('miniapps.settings.systemAllowed') : t('miniapps.settings.systemAsks')}
            </span>
            {allowed ? (
              <ActionButton variant="danger" size="sm" onAction={() => onRevoke(capability)}>
                {t('miniapps.settings.revoke')}
              </ActionButton>
            ) : null}
          </div>
        )
      })}
      {needed.map((access) =>
        detail.macAccess[access] ? null : (
          <div className="miniapp-settings-line" key={access}>
            <span className="miniapp-settings-problem">
              {t(`miniapps.settings.macOff.${access}`)}
            </span>
            <ActionButton
              variant="outline"
              size="sm"
              onAction={async () => {
                const reply = await window.owlto.miniapps.openSystemSettings(access)
                if (!reply.ok) throw new Error(reply.error.message)
                return 'quiet'
              }}
            >
              {t('miniapps.access.open')}
            </ActionButton>
          </div>
        )
      )}
    </section>
  )
}
