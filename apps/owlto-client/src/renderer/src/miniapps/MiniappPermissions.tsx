import {
  MINIAPP_SYSTEM_CAPABILITIES,
  type MiniappCapability,
  type MiniappDetail,
  type MiniappMacAccess
} from '@owlto/sdk/shared/miniapps'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Switch } from '@renderer/components/ui/switch'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingsGroup, SettingsLine } from './MiniappSettingsRows'

/** The macOS setting each system capability needs. */
const NEEDS: Record<(typeof MINIAPP_SYSTEM_CAPABILITIES)[number], MiniappMacAccess> = {
  selection: 'accessibility',
  insert: 'accessibility',
  screen: 'screen'
}

/** The order capabilities are listed in: AI first, then what acts on the rest of the Mac. */
const ORDER: MiniappCapability[] = ['ai', ...MINIAPP_SYSTEM_CAPABILITIES]

/**
 * One switch per capability the app declares: on when the user allowed it, off when the app
 * asks first. Below them, a line for each macOS access Owlto lacks, with a way to that setting.
 * Hidden when the app declares none.
 */
export function PermissionsSection({
  detail,
  onGrant
}: {
  detail: MiniappDetail
  onGrant: (capability: MiniappCapability, allowed: boolean) => Promise<void>
}) {
  const { t } = useTranslation()
  const id = useId()
  const declared = ORDER.filter(
    (capability) => detail.manifest?.permissions.includes(capability) ?? false
  )
  if (declared.length === 0) return null
  const needed = [
    ...new Set(
      MINIAPP_SYSTEM_CAPABILITIES.filter((capability) => declared.includes(capability)).map(
        (capability) => NEEDS[capability]
      )
    )
  ].sort()
  return (
    <SettingsGroup title={t('miniapps.settings.permissions')}>
      {declared.map((capability) => (
        <SettingsLine
          key={capability}
          label={t(`miniapps.settings.capability.${capability}`)}
          htmlFor={`${id}-${capability}`}
        >
          <Switch
            id={`${id}-${capability}`}
            checked={detail.granted.includes(capability)}
            onCheckedChange={(allowed) => void onGrant(capability, allowed)}
          />
        </SettingsLine>
      ))}
      {needed.map((access) =>
        detail.macAccess[access] ? null : (
          <SettingsLine key={access} label={t(`miniapps.settings.macOff.${access}`)} tone="problem">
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
          </SettingsLine>
        )
      )}
    </SettingsGroup>
  )
}
