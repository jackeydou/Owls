import { IconButton } from '@renderer/components/ui/icon-button'
import { FileCodeIcon, PencilIcon, RefreshIcon } from '@renderer/components/ui/icons'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  directiveAppId,
  NOTE_FRAME_HEIGHT_MESSAGE,
  NOTE_FRAME_MAX_HEIGHT,
  NOTE_FRAME_MIN_HEIGHT,
  type NoteDirective,
  noteAssetUrl,
  noteFrameHeight
} from '../../../../shared/note-directives'
import { MiniappCard } from '../../miniapps/MiniappCard'
import './note-directives.css'

type Props = {
  directive: NoteDirective
  /** The note the directive is in; null where there is none, such as a board being built. */
  noteId: string | null
  /** False draws a compact stand-in instead of the page, as on board tiles. */
  live: boolean
  /** Shows the directive's Markdown for editing; absent where the note is read-only. */
  onEditSource?: () => void
}

/** A note directive drawn as a block: an `::html` page, or an `::app` card. */
export function NoteDirectiveBlock(props: Props) {
  const { directive, live, onEditSource } = props
  if (directive.name === 'app')
    return (
      <MiniappCard
        appId={directiveAppId(directive)}
        title={directive.attrs.title}
        interactive={live}
        onEditSource={onEditSource}
      />
    )
  return <HtmlDirectiveBlock {...props} />
}

/**
 * `::html{src=…}` shows the note's own HTML file in a sandboxed frame (scripts and the
 * note's files only, no network, no app access; main serves it under a strict policy). The
 * frame grows to the page's height within range. Files are served uncached, so reloading
 * (or reopening the note) shows their latest text.
 */
function HtmlDirectiveBlock({ directive, noteId, live, onEditSource }: Props) {
  const { t } = useTranslation()
  const [reloads, setReloads] = useState(0)
  const src = directive.attrs.src ?? ''
  const url = noteId ? noteAssetUrl(noteId, src) : null
  const label = directive.attrs.title || src || t('cards.directive.html')
  return (
    <figure className="note-directive" data-live={live && url ? 'true' : 'false'}>
      <div className="note-directive-header">
        <span className="note-directive-label">
          <FileCodeIcon size={14} aria-hidden />
          <span>{label}</span>
        </span>
        <div className="note-directive-actions">
          {live && url ? (
            <IconButton
              size="sm"
              label={t('cards.directive.reload')}
              tooltip={t('cards.directive.reload')}
              icon={<RefreshIcon size={14} />}
              onClick={() => setReloads((count) => count + 1)}
            />
          ) : null}
          {onEditSource ? (
            <IconButton
              size="sm"
              label={t('cards.directive.editSource')}
              tooltip={t('cards.directive.editSource')}
              icon={<PencilIcon size={14} />}
              onClick={onEditSource}
            />
          ) : null}
        </div>
      </div>
      {!url ? (
        <p className="note-directive-note" role="note">
          {noteId && src ? t('cards.directive.badSrc') : t('cards.directive.noSrc')}
        </p>
      ) : live ? (
        <NoteFrame
          key={`${url}#${reloads}`}
          url={url}
          title={label}
          height={noteFrameHeight(directive.attrs.height)}
        />
      ) : (
        <p className="note-directive-note">{t('cards.directive.openToView')}</p>
      )}
    </figure>
  )
}

function NoteFrame({ url, title, height }: { url: string; title: string; height: number }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [fitted, setFitted] = useState<number | null>(null)
  useEffect(() => {
    // Only this frame's own page may size it; the message carries nothing else.
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const data: unknown = event.data
      if (!data || typeof data !== 'object') return
      const { type, height: content } = data as { type?: unknown; height?: unknown }
      if (type !== NOTE_FRAME_HEIGHT_MESSAGE || typeof content !== 'number') return
      if (!Number.isFinite(content)) return
      setFitted(
        Math.min(NOTE_FRAME_MAX_HEIGHT, Math.max(NOTE_FRAME_MIN_HEIGHT, Math.ceil(content)))
      )
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])
  return (
    <iframe
      ref={frame}
      className="note-directive-frame"
      src={url}
      title={title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      loading="lazy"
      style={{ height: fitted ?? height }}
    />
  )
}
