import type { BrowserFrame, BrowserInput, BrowserTab } from '@owlto/sdk/shared/browser-panel'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { browserActions } from './store'

type InputEvent = BrowserInput['event']
type MouseInput = Extract<InputEvent, { kind: 'mouse' }>

const BUTTONS: MouseInput['button'][] = ['left', 'middle', 'right']
const WATCH_DELAY_MS = 150

/** CDP's modifier bits: Alt 1, Ctrl 2, Meta 4, Shift 8. */
function modifiers(event: {
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
}) {
  return (
    (event.altKey ? 1 : 0) |
    (event.ctrlKey ? 2 : 0) |
    (event.metaKey ? 4 : 0) |
    (event.shiftKey ? 8 : 0)
  )
}

/** What a key types into the page, for keys that type anything. */
function keyText(event: KeyboardEvent | React.KeyboardEvent): string {
  if (event.ctrlKey || event.metaKey) return ''
  if (event.key === 'Enter') return '\r'
  return event.key.length === 1 ? event.key : ''
}

/**
 * The page as frames the host streams, for a host whose browser runs elsewhere (the
 * server). While the user holds the tab, their mouse and keys go back to the page; while a
 * worker drives it, the frames are only to watch.
 */
export function StreamViewport({ tab, inset }: { tab: BrowserTab; inset: number }) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const frameSize = useRef<{ width: number; height: number } | null>(null)
  const [shown, setShown] = useState(false)
  const interactive = tab.control.kind !== 'agent'
  const interactiveRef = useRef(interactive)
  interactiveRef.current = interactive

  // Frames of this tab only; a frame of the tab shown before arrives late sometimes.
  useEffect(() => {
    setShown(false)
    frameSize.current = null
    return window.owlto.browser.onFrame((frame: BrowserFrame) => {
      if (frame.tabId !== tab.id || !image.current) return
      image.current.src = `data:image/jpeg;base64,${frame.data}`
      frameSize.current = { width: frame.width, height: frame.height }
      setShown(true)
    })
  }, [tab.id])

  // The host renders the page at the panel's size; a resize asks again after a short pause.
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    let timer = 0
    const report = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const rect = element.getBoundingClientRect()
        const width = Math.round(rect.width - inset * 2)
        const height = Math.round(rect.height - inset * 2)
        if (width < 100 || height < 100) return
        browserActions.watch({ tabId: tab.id, width, height })
      }, WATCH_DELAY_MS)
    }
    const observer = new ResizeObserver(report)
    observer.observe(element)
    report()
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
      browserActions.watch(null)
    }
  }, [tab.id, inset])

  const send = (event: InputEvent) => {
    if (interactiveRef.current) browserActions.input({ tabId: tab.id, event })
  }
  const pagePoint = (clientX: number, clientY: number) => {
    const rect = image.current?.getBoundingClientRect()
    const size = frameSize.current
    if (!rect || !size || rect.width === 0 || rect.height === 0) return null
    return {
      x: Math.max(0, ((clientX - rect.left) / rect.width) * size.width),
      y: Math.max(0, ((clientY - rect.top) / rect.height) * size.height)
    }
  }
  const mouse = (
    type: MouseInput['type'],
    event: { clientX: number; clientY: number; button: number; detail: number } & Parameters<
      typeof modifiers
    >[0],
    delta = { x: 0, y: 0 }
  ) => {
    const point = pagePoint(event.clientX, event.clientY)
    if (!point) return
    send({
      kind: 'mouse',
      type,
      ...point,
      button:
        type === 'mouseMoved' || type === 'mouseWheel' ? 'none' : (BUTTONS[event.button] ?? 'left'),
      clickCount:
        type === 'mousePressed' || type === 'mouseReleased'
          ? Math.min(3, Math.max(1, event.detail))
          : 0,
      deltaX: delta.x,
      deltaY: delta.y,
      modifiers: modifiers(event)
    })
  }

  // Wheel needs a listener that is not passive, so the panel itself does not scroll.
  useEffect(() => {
    const element = image.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      if (!interactiveRef.current) return
      event.preventDefault()
      mouse('mouseWheel', { ...event, button: 0, detail: 0 }, { x: event.deltaX, y: event.deltaY })
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  })

  let moveFrame = 0
  return (
    <div
      ref={box}
      className="browser-viewport browser-stream"
      role="tabpanel"
      data-control={tab.control.kind}
      data-speaker={tab.owner.kind === 'worker' ? tab.owner.provider : undefined}
    >
      {!shown && <p className="browser-stream-waiting">{t('browser.streamWaiting')}</p>}
      <img
        ref={image}
        alt={t('browser.page')}
        className="browser-stream-page"
        style={{ top: inset, left: inset, ['--stream-inset' as string]: `${inset}px` }}
        data-shown={shown || undefined}
        data-interactive={interactive || undefined}
        tabIndex={interactive ? 0 : -1}
        draggable={false}
        onMouseDown={(event) => {
          event.preventDefault()
          event.currentTarget.focus()
          mouse('mousePressed', event)
        }}
        onMouseUp={(event) => mouse('mouseReleased', event)}
        onMouseMove={(event) => {
          const { clientX, clientY, button, detail, altKey, ctrlKey, metaKey, shiftKey } = event
          cancelAnimationFrame(moveFrame)
          moveFrame = requestAnimationFrame(() =>
            mouse('mouseMoved', {
              clientX,
              clientY,
              button,
              detail,
              altKey,
              ctrlKey,
              metaKey,
              shiftKey
            })
          )
        }}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (!interactive) return
          // Paste arrives as its own event with the text.
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') return
          event.preventDefault()
          send({
            kind: 'key',
            type: 'keyDown',
            key: event.key.slice(0, 32),
            code: event.code.slice(0, 32),
            text: keyText(event),
            keyCode: event.keyCode & 0xff,
            modifiers: modifiers(event)
          })
        }}
        onKeyUp={(event) => {
          if (!interactive) return
          event.preventDefault()
          send({
            kind: 'key',
            type: 'keyUp',
            key: event.key.slice(0, 32),
            code: event.code.slice(0, 32),
            text: '',
            keyCode: event.keyCode & 0xff,
            modifiers: modifiers(event)
          })
        }}
        onPaste={(event) => {
          const text = event.clipboardData.getData('text/plain')
          if (!interactive || !text) return
          event.preventDefault()
          send({ kind: 'text', text: text.slice(0, 10_000) })
        }}
      />
    </div>
  )
}
