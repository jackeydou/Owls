import {
  MINIAPP_CALL_MESSAGE,
  MINIAPP_ESCAPE_MESSAGE,
  MINIAPP_EVENT_MESSAGE,
  MINIAPP_PARTIAL_MESSAGE,
  MINIAPP_RESULT_MESSAGE,
  miniappUrl
} from '@owlto/sdk/shared/miniapps'
import { type RefObject, useEffect, useRef } from 'react'

/** Sends an event into the frame, such as `open` when the Quick Window shows. */
export type MiniappEvents = (name: string, data?: unknown) => void

/**
 * A mini app in a sandboxed frame (spike). The frame's page is its only caller: a message
 * counts only when its source is this frame's window, and the app id comes from the frame,
 * never from the message. Calls go to main; results come back to the same window.
 */
export function MiniappFrame({
  appId,
  title,
  className,
  events,
  frameRef,
  onEscape,
  onLoad
}: {
  appId: string
  title: string
  className?: string
  /** Filled with a function that posts events into the frame while it is mounted. */
  events?: RefObject<MiniappEvents | null>
  /** The frame element, such as to move keyboard focus into the app. */
  frameRef?: RefObject<HTMLIFrameElement | null>
  /** The user pressed Escape in the app and the app left it alone. */
  onEscape?: () => void
  /** The app's page finished loading, as after a rebuild. */
  onLoad?: () => void
}) {
  const own = useRef<HTMLIFrameElement>(null)
  const frame = frameRef ?? own
  const escaped = useRef(onEscape)
  escaped.current = onEscape
  useEffect(() => {
    const post = (message: unknown) => frame.current?.contentWindow?.postMessage(message, '*')
    if (events) {
      events.current = (name, data) => post({ type: MINIAPP_EVENT_MESSAGE, name, data })
    }
    // Streamed calls in flight: main's stream id, to the frame's own call id.
    const streams = new Map<string, number>()
    const stopStreams = window.owlto.miniapps.onStream(({ streamId, text }) => {
      const id = streams.get(streamId)
      if (id !== undefined) post({ type: MINIAPP_PARTIAL_MESSAGE, id, text })
    })
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return
      const data: unknown = event.data
      if (!data || typeof data !== 'object') return
      const { type, id, method, args, stream } = data as Record<string, unknown>
      if (type === MINIAPP_ESCAPE_MESSAGE) {
        escaped.current?.()
        return
      }
      if (type !== MINIAPP_CALL_MESSAGE || typeof id !== 'number' || typeof method !== 'string') {
        return
      }
      const streamId = stream === true ? crypto.randomUUID() : undefined
      if (streamId) streams.set(streamId, id)
      void window.owlto.miniapps
        .call({ appId, method, args, streamId })
        .then((reply) =>
          post(
            reply.ok
              ? { type: MINIAPP_RESULT_MESSAGE, id, ok: true, value: reply.value }
              : { type: MINIAPP_RESULT_MESSAGE, id, ok: false, message: reply.error.message }
          )
        )
        .finally(() => {
          if (streamId) streams.delete(streamId)
        })
    }
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
      stopStreams()
      if (events) events.current = null
    }
  }, [appId, events, frame])
  return (
    <iframe
      ref={frame}
      className={className}
      src={miniappUrl(appId)}
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      onLoad={onLoad}
    />
  )
}
