import type { Router, SessionItem } from '@owlto/sdk/shared/app'
import { IconButton } from '@renderer/components/ui/icon-button'
import { ArrowDownIcon } from '@renderer/components/ui/icons'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { SelectionActions } from './SelectionActions'

/** Room left above the editor when it is scrolled to the top. */
const TAIL_GAP = 16
/** How close to the natural end still counts as following the thread. */
const FOLLOW_SLACK = 120
/** How close to the top asks for older rows. */
const TOP_SLACK = 400
/** How long the view holds its place while older rows load in above it. */
const HOLD_MS = 2000
/** How far above the natural end the view must be before the jump-to-end button shows. */
const JUMP_SLACK = 240

/**
 * The spacer below the thread is sized so the editor's top can reach the top of the view,
 * pushing the history out of sight. The "natural end" is the scroll position where the
 * editor's bottom meets the view's bottom; anything past it is spacer.
 */
function naturalEnd(scroller: HTMLElement, spacer: HTMLElement) {
  return Math.max(0, scroller.scrollHeight - scroller.clientHeight - spacer.offsetHeight)
}
function sizeSpacer(scroller: HTMLElement, content: HTMLElement, spacer: HTMLElement) {
  const editor = content.querySelector<HTMLElement>('.router-editor')
  if (!editor) {
    spacer.style.height = '0px'
    return
  }
  const below = content.getBoundingClientRect().bottom - editor.getBoundingClientRect().top
  spacer.style.height = `${Math.max(0, Math.round(scroller.clientHeight - below - TAIL_GAP))}px`
}

/** A focused editor under the rest; a click on the page's blank space lands there. */
function focusEditor(scroller: HTMLElement) {
  if (!window.getSelection()?.isCollapsed) return
  scroller
    .querySelector<HTMLElement>('.router-editor .router-draft-input')
    ?.focus({ preventScroll: true })
}

/**
 * The scrolling column of a conversation: the rows, then the editor, then room for the
 * editor to reach the top. It follows new content while the user is at the end, and moves a
 * message the user just sent to the top so the reply has the view below it.
 */
export function TimelineFrame({
  scope,
  lastUser,
  loaded,
  router,
  itemOf,
  onNearTop,
  startAtEnd = false,
  jumpLabel,
  editor,
  children
}: {
  /** What the column shows; a change is a new conversation, not a sent message. */
  scope: string | undefined
  /** The entry id of the user's latest message. */
  lastUser: string | undefined
  loaded: boolean
  /** Where selection tools quote to. */
  router: Router | undefined
  itemOf: (entryId: string) => SessionItem | null
  /**
   * Called when the user scrolls near the top; true when older rows will load in above, so
   * the view holds its place for them.
   */
  onNearTop?: () => boolean
  /** Opens a new scope at its end once it has loaded, for rows that arrive all at once. */
  startAtEnd?: boolean
  /** Shows a button that scrolls back to the end while the user reads further up. */
  jumpLabel?: string
  editor: ReactNode
  children: ReactNode
}) {
  const scroll = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const spacer = useRef<HTMLDivElement>(null)
  const nearBottom = useRef(true)
  /**
   * The scroll position at the last scroll event. Only a move up leaves the end: a scroll
   * event can arrive after more rows came in, so a distance from the end alone would read
   * the view's own following as the user scrolling away.
   */
  const lastTop = useRef(0)
  const [away, setAway] = useState(false)
  /** Set while a smooth scroll to a just-sent message runs, so following does not cut it off. */
  const pinning = useRef(false)
  /**
   * While older rows load in above, the distance from the view's top to the bottom of the
   * content, so rows growing above leave what the user reads in place.
   */
  const hold = useRef<{ fromBottom: number; until: number } | null>(null)
  // Watches the size, not the entries: streaming, the tray, and the draft all grow the thread.
  // Following keeps the editor in view: past the natural end (history scrolled away) the view
  // stays put while a reply grows above the editor, until the editor reaches the bottom.
  useEffect(() => {
    const scroller = scroll.current
    const body = content.current
    const tail = spacer.current
    if (!scroller || !body || !tail) return
    const observer = new ResizeObserver(() => {
      sizeSpacer(scroller, body, tail)
      const held = hold.current
      if (held && Date.now() < held.until) {
        scroller.scrollTop = scroller.scrollHeight - held.fromBottom
        return
      }
      hold.current = null
      const end = naturalEnd(scroller, tail)
      if (nearBottom.current && !pinning.current && scroller.scrollTop < end) {
        scroller.scrollTop = end
      }
      // Rows that grow under a view the user scrolled up from bring the button back too.
      if (jumpLabel) setAway(scroller.scrollTop < end - JUMP_SLACK)
    })
    observer.observe(body)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [jumpLabel])
  /** The scope last opened at its end. */
  const opened = useRef<string | undefined | null>(null)
  useLayoutEffect(() => {
    if (!startAtEnd || !loaded || opened.current === scope) return
    opened.current = scope
    const scroller = scroll.current
    const tail = spacer.current
    if (!scroller || !tail || !content.current) return
    sizeSpacer(scroller, content.current, tail)
    nearBottom.current = true
    scroller.scrollTop = naturalEnd(scroller, tail)
  }, [startAtEnd, scope, loaded])
  const seen = useRef<{ scope: string | undefined; lastUser: string | undefined } | null>(null)
  useLayoutEffect(() => {
    const previous = seen.current
    seen.current = loaded ? { scope, lastUser } : null
    const scroller = scroll.current
    const tail = spacer.current
    if (!previous || previous.scope !== scope || !lastUser || previous.lastUser === lastUser) return
    const row = scroller?.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(lastUser)}"]`)
    if (!scroller || !tail || !content.current || !row) return
    sizeSpacer(scroller, content.current, tail)
    const top =
      scroller.scrollTop +
      row.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top -
      TAIL_GAP
    pinning.current = true
    nearBottom.current = true
    const done = () => {
      pinning.current = false
      scroller.removeEventListener('scrollend', done)
    }
    scroller.addEventListener('scrollend', done)
    scroller.scrollTo({ top: Math.max(top, 0), behavior: 'smooth' })
    // No scroll happens when the row is already in place, so no scrollend either.
    const fallback = window.setTimeout(done, 1000)
    return () => {
      window.clearTimeout(fallback)
      done()
    }
  }, [scope, lastUser, loaded])
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer shortcut; Tab reaches the editor. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a pointer shortcut; Tab reaches the editor. */}
      <div
        className="owlto-conversation-scroll"
        ref={scroll}
        onScroll={() => {
          const el = scroll.current
          if (!el || !spacer.current) return
          const end = naturalEnd(el, spacer.current)
          if (el.scrollTop >= end - FOLLOW_SLACK) nearBottom.current = true
          else if (el.scrollTop < lastTop.current - 1) nearBottom.current = false
          lastTop.current = el.scrollTop
          if (jumpLabel) setAway(el.scrollTop < end - JUMP_SLACK)
          const fromBottom = el.scrollHeight - el.scrollTop
          if (hold.current && Date.now() < hold.current.until) {
            hold.current.fromBottom = fromBottom
          } else if (onNearTop && el.scrollTop < TOP_SLACK && onNearTop()) {
            hold.current = { fromBottom, until: Date.now() + HOLD_MS }
          }
        }}
        style={onNearTop ? { overflowAnchor: 'none' } : undefined}
        onClick={(event) => {
          if (
            event.target === scroll.current ||
            event.target === content.current ||
            event.target === spacer.current
          )
            focusEditor(event.currentTarget)
        }}
      >
        <div className="owlto-conversation" ref={content}>
          {children}
          {editor}
        </div>
        <div className="router-tail-space" ref={spacer} aria-hidden="true" />
      </div>
      {jumpLabel && away ? (
        // Zero height after the scroller: the button floats just above whatever comes next.
        <div className="owlto-jump-end-anchor">
          <IconButton
            className="owlto-jump-end"
            variant="outline"
            icon={<ArrowDownIcon size={16} />}
            label={jumpLabel}
            tooltip={jumpLabel}
            onClick={() => {
              const scroller = scroll.current
              const tail = spacer.current
              if (!scroller || !tail) return
              nearBottom.current = true
              setAway(false)
              scroller.scrollTo({ top: naturalEnd(scroller, tail), behavior: 'smooth' })
            }}
          />
        </div>
      ) : null}
      <SelectionActions scroller={scroll} router={router} itemOf={itemOf} />
    </>
  )
}
