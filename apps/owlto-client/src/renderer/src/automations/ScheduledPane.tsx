import type { Automation, AutomationScope } from '@owlto/sdk/shared/automations'
import { ActionIconButton } from '@renderer/components/ui/action-button'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  EllipsisIcon,
  ExternalLinkIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  TrashIcon
} from '@renderer/components/ui/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger
} from '@renderer/components/ui/menu'
import { Switch } from '@renderer/components/ui/switch'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { useCurrentChannel } from '../router/Channels'
import { useSingleThread } from '../router/single-thread'
import { useRouterStore } from '../router/store'
import { AutomationDialog } from './AutomationDialog'
import { useScheduleText, useWhen } from './schedule-text'
import { useAutomationsStore, watchAutomations } from './store'
import './automations.css'

function RowMenu({ automation }: { automation: Automation }) {
  const { t } = useTranslation()
  const { edit, remove } = useAutomationsStore()
  const showThread = useAppStore((s) => s.showThread)
  const routers = useRouterStore((s) => s.routers)
  const [confirm, setConfirm] = useState(false)
  const threadId = automation.target.threadId ?? automation.lastRun?.threadId ?? null
  const thread = threadId ? routers.find((r) => r.id === threadId) : undefined
  return (
    <Menu onOpenChange={(open) => open || setConfirm(false)}>
      <MenuTrigger asChild>
        <IconButton
          size="sm"
          label={t('automations.more')}
          tooltip={t('automations.more')}
          icon={<EllipsisIcon size={16} />}
        />
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem onSelect={() => edit({ kind: 'edit', automation })}>
          <PencilIcon size={14} />
          {t('automations.edit')}
        </MenuItem>
        {thread ? (
          <MenuItem onSelect={() => showThread(thread.id)}>
            <ExternalLinkIcon size={14} />
            {t('automations.openThread')}
          </MenuItem>
        ) : null}
        <MenuSeparator />
        <MenuItem
          className="text-destructive"
          onSelect={(event) => {
            if (confirm) return void remove(automation.id)
            event.preventDefault()
            setConfirm(true)
          }}
        >
          <TrashIcon size={14} />
          {t(confirm ? 'automations.confirmDelete' : 'automations.delete')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

function Row({ automation }: { automation: Automation }) {
  const { t } = useTranslation()
  const scheduleText = useScheduleText()
  const when = useWhen()
  const { edit, setEnabled, runNow } = useAutomationsStore()
  const failed = automation.lastRun?.status === 'failed' ? automation.lastRun : null
  return (
    <li className={automation.enabled ? 'scheduled-row' : 'scheduled-row paused'}>
      <button
        type="button"
        className="scheduled-main"
        onClick={() => edit({ kind: 'edit', automation })}
      >
        <strong>{automation.name}</strong>
        <span className="scheduled-meta">
          <span>{scheduleText(automation.schedule)}</span>
          <span className={failed ? 'bad' : undefined}>
            {failed
              ? t('automations.lastFailed', { time: when(failed.at) })
              : automation.nextRunAt
                ? t('automations.nextRun', { time: when(automation.nextRunAt) })
                : t('automations.paused')}
          </span>
        </span>
        <span className="scheduled-instructions">{automation.instructions}</span>
      </button>
      <div className="scheduled-side">
        <ActionIconButton
          size="sm"
          label={t('automations.runNow')}
          tooltip={t('automations.runNow')}
          icon={<PlayIcon size={15} />}
          onAction={async () => {
            await runNow(automation.id)
            return 'done'
          }}
        />
        <Switch
          checked={automation.enabled}
          aria-label={t('automations.enable', { name: automation.name })}
          onCheckedChange={(enabled) => void setEnabled(automation.id, enabled)}
        />
        <RowMenu automation={automation} />
      </div>
    </li>
  )
}

/**
 * The right sidebar's scheduled tasks. In single-thread mode each channel and the main
 * conversation keep their own list, and the one in view shows; otherwise every task shows.
 */
export function ScheduledPane() {
  const { t } = useTranslation()
  const { automations, failed, editing, edit } = useAutomationsStore()
  const single = useSingleThread()
  const channelId = useCurrentChannel()?.id ?? null
  useEffect(() => {
    const scope: AutomationScope | undefined = single ? { channelId } : undefined
    return watchAutomations(scope)
  }, [single, channelId])
  const create = () => edit({ kind: 'new', channelId: single ? channelId : null })
  return (
    <section className="router-right-pane scheduled-pane" aria-label={t('automations.title')}>
      <header>
        <h2>{t('automations.title')}</h2>
        <IconButton
          size="sm"
          label={t('automations.new')}
          tooltip={t('automations.new')}
          tooltipSide="left"
          icon={<PlusIcon size={16} />}
          onClick={create}
        />
      </header>
      {failed ? <p className="scheduled-note bad">{t('automations.failed')}</p> : null}
      {!automations ? (
        failed ? null : (
          <p className="scheduled-note">{t('automations.loading')}</p>
        )
      ) : automations.length ? (
        <ul className="scheduled-list" aria-label={t('automations.list')}>
          {automations.map((automation) => (
            <Row key={automation.id} automation={automation} />
          ))}
        </ul>
      ) : (
        <p className="scheduled-note">{t('automations.empty')}</p>
      )}
      {automations ? <p className="scheduled-note">{t('automations.openNote')}</p> : null}
      {editing ? <AutomationDialog editing={editing} onClose={() => edit(null)} /> : null}
    </section>
  )
}
