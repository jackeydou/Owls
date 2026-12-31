import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react-dom'
import type { FilePreview, FileTarget } from '@owlto/sdk/shared/file-preview'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import { FileCodeIcon, LoaderIcon, XIcon } from '@renderer/components/ui/icons'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { backendFor } from '../remote/backend'
import { ImageViewer } from './ImageViewer'

/** How long the pointer rests on a preview before its card shows, and leaves before it hides. */
const OPEN_DELAY_MS = 250
const CLOSE_DELAY_MS = 80
/** An HTML preview's card shows the page laid out this wide, scaled down to the card. */
const PAGE_WIDTH = 1280
const PAGE_HEIGHT = 800
const CARD_WIDTH = 320
/** Reads kept for previews hovered lately, so hovering again does not read the file again. */
const CACHE_LIMIT = 24

/** What a preview shows: its image, its page, or nothing this device can render. */
export type PreviewView =
  | { kind: 'image'; src: string }
  | { kind: 'page'; url: string }
  | { kind: 'none' }

function viewOf(preview: FilePreview, remote: boolean): PreviewView {
  if (preview.body.kind === 'image') return { kind: 'image', src: preview.body.dataUrl }
  const task = preview.taskPreview
  // Another Mac's page is served from its own disk, so it cannot be framed here.
  if (task?.format === 'html' && task.view.kind === 'render' && !remote)
    return { kind: 'page', url: task.view.url }
  return { kind: 'none' }
}

const cache = new Map<string, Promise<PreviewView>>()

/** Reads a preview once per device and target; a failed read is tried again next time. */
export function loadPreviewView(target: FileTarget, device: string | null): Promise<PreviewView> {
  const key = JSON.stringify([device, target.ref, target.base])
  const hit = cache.get(key)
  if (hit) return hit
  const read = backendFor(device)
    .previewFile(target)
    .then((reply): PreviewView => {
      if (!reply.ok || reply.value.status !== 'ok') throw new Error('unavailable')
      return viewOf(reply.value.preview, device !== null)
    })
  cache.set(key, read)
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  read.catch(() => cache.delete(key))
  return read
}

/** A worker's HTML page in a sandboxed frame: scripts run, but with no way out of it. */
function PageFrame({ url, title }: { url: string; title: string }) {
  const { t } = useTranslation()
  return (
    <iframe
      src={url}
      title={t('files.previewFrame', { title })}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
    />
  )
}

type CardState =
  | { kind: 'loading' }
  | { kind: 'ready'; view: Exclude<PreviewView, { kind: 'none' }> }
  | { kind: 'closed' }

/**
 * A small card with the preview, placed where the pointer came onto the anchor (or under
 * it on keyboard focus). It only shows; the pointer passes through it.
 */
function HoverCard({
  point,
  anchor,
  state,
  title
}: {
  point: { x: number; y: number } | null
  anchor: HTMLElement
  state: CardState
  title: string
}) {
  const { t } = useTranslation()
  const { refs, floatingStyles, isPositioned } = useFloating({
    placement: 'bottom-start',
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
    middleware: [offset(12), flip({ padding: 8 }), shift({ padding: 8 })]
  })
  useEffect(() => {
    if (!point) {
      refs.setReference(anchor)
      return
    }
    refs.setReference({
      getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0),
      contextElement: anchor
    })
  }, [anchor, point, refs])
  if (state.kind === 'closed') return null
  let body: ReactNode
  if (state.kind === 'loading')
    body = (
      <div className="artifact-hover-loading" role="status">
        <LoaderIcon size={16} className="animate-spin" aria-label={t('files.previewLoading')} />
      </div>
    )
  else if (state.view.kind === 'image') body = <img src={state.view.src} alt={title} />
  else
    body = (
      <div className="artifact-hover-page">
        <div
          className="artifact-hover-page-scale"
          style={{
            width: PAGE_WIDTH,
            height: PAGE_HEIGHT,
            transform: `scale(${CARD_WIDTH / PAGE_WIDTH})`
          }}
        >
          <PageFrame url={state.view.url} title={title} />
        </div>
      </div>
    )
  return createPortal(
    <div
      ref={refs.setFloating}
      className="artifact-hover-card owl-floating"
      data-kind={state.kind === 'ready' ? state.view.kind : 'loading'}
      style={{ ...floatingStyles, visibility: isPositioned ? 'visible' : 'hidden' }}
      aria-hidden
    >
      {body}
    </div>,
    document.body
  )
}

/** An HTML preview at full size in a modal, with a way to its source in the file viewer. */
function PageViewer({
  url,
  title,
  onClose,
  onOpenFile
}: {
  url: string
  title: string
  onClose: () => void
  onOpenFile: () => void
}) {
  const { t } = useTranslation()
  return (
    <Dialog
      className="image-viewer artifact-page-viewer"
      aria-label={t('imageViewer.label', { name: title })}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <header className="image-viewer-head">
        <span className="image-viewer-name">{title}</span>
        <IconButton
          size="sm"
          label={t('worker.previewInViewer')}
          tooltip={t('worker.previewInViewer')}
          icon={<FileCodeIcon size={15} />}
          onClick={onOpenFile}
        />
        <IconButton
          size="sm"
          label={t('imageViewer.close')}
          tooltip={t('imageViewer.close')}
          icon={<XIcon size={15} />}
          onClick={onClose}
        />
      </header>
      <div className="artifact-page-viewer-stage">
        <PageFrame url={url} title={title} />
      </div>
    </Dialog>
  )
}

/**
 * A preview's title: resting on it shows the preview in a card where the pointer is, and
 * a click shows it large. What this device cannot render opens in the file viewer.
 */
export function PreviewArtifactTitle({
  target,
  device,
  title,
  onOpenFile
}: {
  target: FileTarget
  device: string | null
  title: string
  onOpenFile: () => void
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLButtonElement | null>(null)
  const [hover, setHover] = useState<{ point: { x: number; y: number } | null } | null>(null)
  const [card, setCard] = useState<CardState>({ kind: 'closed' })
  const [large, setLarge] = useState<Exclude<PreviewView, { kind: 'none' }> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clear = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new read only when the hover or file changes
  useEffect(() => {
    if (!hover) {
      setCard({ kind: 'closed' })
      return
    }
    let live = true
    setCard({ kind: 'loading' })
    loadPreviewView(target, device).then(
      (view) => {
        if (live) setCard(view.kind === 'none' ? { kind: 'closed' } : { kind: 'ready', view })
      },
      () => {
        if (live) setCard({ kind: 'closed' })
      }
    )
    return () => {
      live = false
    }
  }, [hover, target.ref, device])

  const show = (point: { x: number; y: number } | null) => {
    clear()
    timer.current = setTimeout(() => setHover({ point }), OPEN_DELAY_MS)
  }
  const hide = () => {
    clear()
    timer.current = setTimeout(() => setHover(null), CLOSE_DELAY_MS)
  }
  const enlarge = async () => {
    clear()
    setHover(null)
    const view = await loadPreviewView(target, device).catch(() => null)
    if (view && view.kind !== 'none') setLarge(view)
    else onOpenFile()
  }

  return (
    <>
      <button
        ref={ref}
        type="button"
        className="worker-artifact-name"
        aria-label={t('worker.openPreviewLabel', { title })}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') show({ x: event.clientX, y: event.clientY })
        }}
        onPointerLeave={hide}
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) show(null)
        }}
        onBlur={hide}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && hover) {
            event.stopPropagation()
            clear()
            setHover(null)
          }
        }}
        onClick={() => void enlarge()}
      >
        {title}
      </button>
      {hover && ref.current ? (
        <HoverCard point={hover.point} anchor={ref.current} state={card} title={title} />
      ) : null}
      {large?.kind === 'image' ? (
        <ImageViewer
          images={[{ key: target.ref, name: title, src: large.src }]}
          index={0}
          onIndex={() => {}}
          onClose={() => setLarge(null)}
        />
      ) : null}
      {large?.kind === 'page' ? (
        <PageViewer
          url={large.url}
          title={title}
          onClose={() => setLarge(null)}
          onOpenFile={() => {
            setLarge(null)
            onOpenFile()
          }}
        />
      ) : null}
    </>
  )
}
