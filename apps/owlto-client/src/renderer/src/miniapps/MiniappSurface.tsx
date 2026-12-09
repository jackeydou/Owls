import { ActionButton } from '@renderer/components/ui/action-button'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MiniappAsk } from '../../../shared/miniapps'
import { type MiniappEvents, MiniappFrame } from './MiniappFrame'
import './miniapps.css'

export type MiniappSurfaceKind = 'app' | 'quick'

/**
 * The page of a window that shows one mini app (spike): the app's own window, or the Quick
 * Window. Main shows the Quick Window on the hotkey and tells this page, which passes `open`
 * on to the app; Escape hides it again.
 */
export function MiniappSurface({ appId, kind }: { appId: string; kind: MiniappSurfaceKind }) {
  const { t } = useTranslation()
  const events = useRef<MiniappEvents | null>(null)
  const [asks, setAsks] = useState<MiniappAsk[]>([])
  useEffect(
    () =>
      window.owlto.miniapps.onAsk((ask) => {
        if (ask.appId === appId) setAsks((waiting) => [...waiting, ask])
      }),
    [appId]
  )
  const answer = async (ask: MiniappAsk, allow: boolean) => {
    await window.owlto.miniapps.answerAsk({ askId: ask.askId, allow })
    setAsks((waiting) => waiting.filter((other) => other.askId !== ask.askId))
  }
  useEffect(() => {
    if (kind !== 'quick') return
    const stopOpen = window.owlto.miniapps.onQuickWindowOpen((open) =>
      events.current?.('open', open)
    )
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void window.owlto.miniapps.hideQuickWindow()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      stopOpen()
      window.removeEventListener('keydown', onKey)
    }
  }, [kind])
  return (
    <main
      className="miniapp-surface"
      aria-label={kind === 'quick' ? t('miniapps.quickWindow') : t('miniapps.appWindow')}
    >
      {asks[0] ? <AskStrip ask={asks[0]} answer={answer} /> : null}
      <MiniappFrame appId={appId} title={appId} className="miniapp-surface-frame" events={events} />
    </main>
  )
}

/** Asks whether the app may use a capability, above the app, until the user answers. */
function AskStrip({
  ask,
  answer
}: {
  ask: MiniappAsk
  answer: (ask: MiniappAsk, allow: boolean) => Promise<void>
}) {
  const { t } = useTranslation()
  return (
    <div className="miniapp-ask" role="alert">
      <p>
        <strong>{t(`miniapps.ask.${ask.capability}`)}</strong>
        <span>{t(`miniapps.ask.${ask.capability}Hint`)}</span>
      </p>
      <div className="miniapp-ask-actions">
        <ActionButton variant="ghost" size="sm" onAction={() => answer(ask, false)}>
          {t('miniapps.ask.deny')}
        </ActionButton>
        <ActionButton size="sm" onAction={() => answer(ask, true)}>
          {t('miniapps.ask.allow')}
        </ActionButton>
      </div>
    </div>
  )
}
