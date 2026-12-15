import { MINIAPP_SKILL_NAME } from '@owlto/sdk/shared/miniapps'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import { LoaderIcon, XIcon } from '@renderer/components/ui/icons'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { failureMessage } from '../app/failures'
import { FileMarkdown } from '../files/FileMarkdown'
import './miniapp-settings.css'

type Loaded =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; text: string; path: string }

/** The bundled mini app skill, read on this Mac and rendered as the file viewer renders Markdown. */
export function MiniappSkillViewer({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const titleId = useId()
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' })

  useEffect(() => {
    let live = true
    void window.owlto
      .previewFile({ ref: 'SKILL.md', base: { kind: 'miniappSkill' } })
      .then((reply) => {
        if (!live) return
        if (!reply.ok) return setLoaded({ kind: 'error', message: failureMessage(reply.error) })
        const result = reply.value
        if (result.status === 'ok' && result.preview.body.kind === 'text')
          return setLoaded({
            kind: 'ready',
            text: result.preview.body.text,
            path: result.preview.path
          })
        setLoaded({ kind: 'error', message: t('features.miniappSkillMissing') })
      })
    return () => {
      live = false
    }
  }, [t])

  return (
    <Dialog
      onClose={onClose}
      aria-labelledby={titleId}
      className="miniapp-skill-viewer w-[min(760px,calc(100vw-48px))]"
    >
      <header className="miniapp-settings-head">
        <h2 id={titleId} translate="no">
          {MINIAPP_SKILL_NAME}
          <span className="miniapp-skill-viewer-file">/SKILL.md</span>
        </h2>
        <IconButton
          icon={<XIcon size={16} />}
          label={t('miniapps.settings.close')}
          onClick={onClose}
        />
      </header>
      <div className="miniapp-skill-viewer-body">
        {loaded.kind === 'loading' ? (
          <div className="miniapp-skill-viewer-state">
            <LoaderIcon
              size={16}
              className="animate-spin"
              aria-label={t('miniapps.settings.loading')}
            />
          </div>
        ) : loaded.kind === 'error' ? (
          <p className="miniapp-settings-problem" role="alert">
            {loaded.message}
          </p>
        ) : (
          <FileMarkdown text={loaded.text} path={loaded.path} />
        )}
      </div>
    </Dialog>
  )
}
