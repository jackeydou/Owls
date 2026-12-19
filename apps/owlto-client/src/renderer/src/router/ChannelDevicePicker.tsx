import { CheckIcon, ChevronDownIcon } from '@renderer/components/ui/icons'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@renderer/components/ui/menu'
import { useTranslation } from 'react-i18next'
import { AssistantAvatar, useAssistant } from '../remote/assistant'
import type { ChannelTarget } from './shared-channels'

const targetKey = (target: ChannelTarget) => target.owner ?? 'local'

function TargetItem({
  target,
  chosen,
  onPick
}: {
  target: ChannelTarget
  chosen: boolean
  onPick: () => void
}) {
  const { t } = useTranslation()
  const assistant = useAssistant(target.owner)
  return (
    <MenuItem disabled={!target.online} onSelect={onPick}>
      <AssistantAvatar assistant={assistant} size={16} />
      <span className="min-w-0 flex-1 truncate">{assistant.deviceName}</span>
      {target.viewed ? (
        <small className="text-muted-foreground">{t('channels.runHere')}</small>
      ) : target.online ? null : (
        <small className="text-muted-foreground">{t('remote.status.offline')}</small>
      )}
      {chosen ? <CheckIcon size={14} /> : null}
    </MenuItem>
  )
}

/**
 * Where the channel's next message runs: this device by default, or another device that has
 * the same channel, or will have it once the message makes its copy. An offline device can't
 * be picked, as in the device switcher.
 */
export function ChannelDevicePicker({
  targets,
  chosen,
  onChoose
}: {
  targets: ChannelTarget[]
  chosen: ChannelTarget
  onChoose: (target: ChannelTarget) => void
}) {
  const { t } = useTranslation()
  const assistant = useAssistant(chosen.owner)
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          className="thread-agent-chip channel-device-chip"
          aria-label={t('channels.runOn', { device: assistant.deviceName })}
        >
          <AssistantAvatar assistant={assistant} size={16} />
          <span>{assistant.deviceName}</span>
          <ChevronDownIcon size={12} aria-hidden />
        </button>
      </MenuTrigger>
      <MenuContent align="start" className="min-w-[220px]">
        {targets.map((target) => (
          <TargetItem
            key={targetKey(target)}
            target={target}
            chosen={targetKey(target) === targetKey(chosen)}
            onPick={() => onChoose(target)}
          />
        ))}
      </MenuContent>
    </Menu>
  )
}
