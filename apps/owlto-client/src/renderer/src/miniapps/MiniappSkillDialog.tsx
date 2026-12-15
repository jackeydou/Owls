import type { Reply } from '@owlto/sdk/shared/app'
import type { MiniappSkillTarget, MiniappSkillTargetId } from '@owlto/sdk/shared/miniapps'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import { XIcon } from '@renderer/components/ui/icons'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import './miniapp-settings.css'

type Loaded =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; targets: MiniappSkillTarget[] }

/**
 * Installs the mini app skill into the skills folders of coding agents the user runs outside
 * Owlto, so they can build mini apps too. Nothing is written until the user presses a button.
 */
export function MiniappSkillDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const titleId = useId()
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' })
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void window.owlto.miniapps.skillTargets().then((reply) => {
      if (!live) return
      setLoaded(
        reply.ok
          ? { kind: 'ready', targets: reply.value }
          : { kind: 'error', message: reply.error.message }
      )
    })
    return () => {
      live = false
    }
  }, [])

  const apply = async (request: Promise<Reply<MiniappSkillTarget[]>>) => {
    setActionError(null)
    const reply = await request
    if (!reply.ok) {
      setActionError(reply.error.message || t('miniapps.skill.failed'))
      throw new Error(reply.error.message)
    }
    setLoaded({ kind: 'ready', targets: reply.value })
    return 'done' as const
  }
  const install = (id: MiniappSkillTargetId) => apply(window.owlto.miniapps.installSkill(id))
  const remove = (id: MiniappSkillTargetId) => apply(window.owlto.miniapps.removeSkill(id))
  const installAll = async () => {
    if (loaded.kind !== 'ready') return 'quiet' as const
    const pending = loaded.targets.filter(
      (target) => target.state === 'missing' || target.state === 'outdated'
    )
    for (const target of pending) await install(target.id)
    return 'done' as const
  }

  const installable =
    loaded.kind === 'ready' &&
    loaded.targets.some((target) => target.state === 'missing' || target.state === 'outdated')

  return (
    <Dialog onClose={onClose} aria-labelledby={titleId} className="miniapp-settings miniapp-skill">
      <header className="miniapp-settings-head">
        <h2 id={titleId}>{t('miniapps.skill.title')}</h2>
        <IconButton
          icon={<XIcon size={16} />}
          label={t('miniapps.settings.close')}
          onClick={onClose}
        />
      </header>
      <p className="miniapp-settings-note">{t('miniapps.skill.intro')}</p>
      {loaded.kind === 'loading' ? (
        <p className="miniapp-settings-note">{t('miniapps.settings.loading')}</p>
      ) : loaded.kind === 'error' ? (
        <p className="miniapp-settings-problem" role="alert">
          {loaded.message || t('miniapps.skill.loadFailed')}
        </p>
      ) : (
        <ul className="miniapp-skill-targets" aria-label={t('miniapps.skill.title')}>
          {loaded.targets.map((target) => (
            <li key={target.id}>
              <div className="miniapp-skill-text">
                <strong>{target.agents.map((agent) => t(`agent.${agent}`)).join(' · ')}</strong>
                <code>{target.folder}</code>
                <small data-state={target.state}>{t(`miniapps.skill.state.${target.state}`)}</small>
              </div>
              {target.state === 'foreign' ? null : (
                <div className="miniapp-skill-actions">
                  {target.state === 'missing' ? null : (
                    <ActionButton
                      variant="outline"
                      size="sm"
                      onAction={() => remove(target.id)}
                      doneLabel={t('miniapps.skill.removed')}
                    >
                      {t('miniapps.skill.remove')}
                    </ActionButton>
                  )}
                  <ActionButton
                    variant={target.state === 'current' ? 'outline' : 'default'}
                    size="sm"
                    onAction={() => install(target.id)}
                    doneLabel={t('miniapps.skill.installed')}
                  >
                    {t(
                      target.state === 'missing'
                        ? 'miniapps.skill.install'
                        : target.state === 'outdated'
                          ? 'miniapps.skill.update'
                          : 'miniapps.skill.reinstall'
                    )}
                  </ActionButton>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {actionError ? (
        <p className="miniapp-settings-problem" role="alert">
          {actionError}
        </p>
      ) : null}
      <p className="miniapp-settings-note">{t('miniapps.skill.note')}</p>
      <footer className="miniapp-settings-foot">
        <ActionButton
          size="sm"
          disabled={!installable}
          onAction={installAll}
          doneLabel={t('miniapps.skill.installed')}
        >
          {t('miniapps.skill.installAll')}
        </ActionButton>
      </footer>
    </Dialog>
  )
}
