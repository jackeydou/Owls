import type { MiniappAppearance, MiniappAsk, MiniappMacAccess } from '@owlto/sdk/shared/miniapps'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import i18next from 'i18next'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type MiniappEvents, MiniappFrame } from './MiniappFrame'
import './miniapps.css'

export type MiniappSurfaceKind = 'app' | 'panel'

/** Shows this page in Owlto's theme and language, as the main window does. */
function applyAppearance({ theme, locale }: MiniappAppearance): void {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
  document.documentElement.lang = locale
  void i18next.changeLanguage(locale)
}

/**
 * The page of a window that shows one mini app: the app's own window, or its floating panel.
 * Each time main shows a panel it tells this page, which passes `open` on to the app; Escape
 * hides the panel again. Owlto's theme and language reach the app as `theme` and `locale`.
 */
export function MiniappSurface({ appId, kind }: { appId: string; kind: MiniappSurfaceKind }) {
  const { t } = useTranslation()
  const events = useRef<MiniappEvents | null>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [asks, setAsks] = useState<MiniappAsk[]>([])
  const [access, setAccess] = useState<MiniappMacAccess | null>(null)
  const appearance = useRef<MiniappAppearance | null>(null)
  // The app's page is served already marked with the appearance; these keep it current.
  const tellApp = useCallback(() => {
    if (!appearance.current) return
    events.current?.('theme', appearance.current.theme)
    events.current?.('locale', appearance.current.locale)
  }, [])
  useEffect(() => {
    let live = true
    const update = (next: MiniappAppearance) => {
      appearance.current = next
      applyAppearance(next)
      tellApp()
    }
    const stop = window.owlto.miniapps.onAppearance(update)
    void window.owlto.miniapps.appearance().then((reply) => {
      // A change that arrived meanwhile is newer than this answer.
      if (live && reply.ok && !appearance.current) update(reply.value)
    })
    return () => {
      live = false
      stop()
    }
  }, [tellApp])
  useEffect(
    () =>
      window.owlto.miniapps.onAsk((ask) => {
        if (ask.appId === appId) setAsks((waiting) => [...waiting, ask])
      }),
    [appId]
  )
  useEffect(
    () =>
      window.owlto.miniapps.onAccessNeeded((needed) => {
        if (needed.appId === appId) setAccess(needed.access)
      }),
    [appId]
  )
  const answer = async (ask: MiniappAsk, allow: boolean) => {
    await window.owlto.miniapps.answerAsk({ askId: ask.askId, allow })
    setAsks((waiting) => waiting.filter((other) => other.askId !== ask.askId))
  }
  useEffect(() => {
    if (kind !== 'panel') return
    const stopOpen = window.owlto.miniapps.onPanelOpen((open) => {
      // Keys go to the app as soon as the panel shows, as in a launcher.
      frame.current?.focus()
      events.current?.('open', open)
    })
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void window.owlto.miniapps.hidePanel()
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
      aria-label={kind === 'panel' ? t('miniapps.panel') : t('miniapps.appWindow')}
    >
      {asks[0] ? (
        <AskStrip ask={asks[0]} answer={answer} />
      ) : access ? (
        <AccessStrip access={access} onDismiss={() => setAccess(null)} />
      ) : null}
      <MiniappFrame
        appId={appId}
        title={appId}
        className="miniapp-surface-frame"
        events={events}
        frameRef={frame}
        onEscape={kind === 'panel' ? () => void window.owlto.miniapps.hidePanel() : undefined}
        onLoad={tellApp}
      />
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

/**
 * Says macOS does not give Owlto what a system call needed, with a way to the setting. Opening
 * System Settings moves focus away, which hides a panel; the strip is gone once it reloads.
 */
function AccessStrip({ access, onDismiss }: { access: MiniappMacAccess; onDismiss: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="miniapp-ask" role="alert">
      <p>
        <strong>{t(`miniapps.access.${access}`)}</strong>
        <span>{t(`miniapps.access.${access}Hint`)}</span>
      </p>
      <div className="miniapp-ask-actions">
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          {t('miniapps.access.dismiss')}
        </Button>
        <ActionButton
          size="sm"
          onAction={async () => {
            const reply = await window.owlto.miniapps.openSystemSettings(access)
            if (!reply.ok) throw new Error(reply.error.message)
            onDismiss()
            return 'quiet'
          }}
        >
          {t('miniapps.access.open')}
        </ActionButton>
      </div>
    </div>
  )
}
