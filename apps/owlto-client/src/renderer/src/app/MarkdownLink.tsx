import { faviconHost, faviconUrl } from '@owlto/sdk/shared/favicons'
import { isLocalHref } from '@owlto/sdk/shared/file-preview'
import { Button } from '@renderer/components/ui/button'
import { CheckIcon, CopyIcon, ExternalLinkIcon } from '@renderer/components/ui/icons'
import { AnchoredPopover, type PopoverPoint } from '@renderer/components/ui/popover'
import { type ComponentProps, type MouseEvent, type ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NoteLink } from '../cards/NoteLink'
import { FileLink, InlineFileCode } from '../files/FileLink'
import { fileHrefPath, noteHrefId } from '../files/remark-file-links'

const WEB_URL = /^https?:\/\//i

/** Main hands `window.open` for http(s) URLs to the system browser and denies the rest. */
function openExternal(url: string): void {
  window.open(url, '_blank', 'noreferrer')
}

const isMac = () => document.documentElement.dataset.platform === 'darwin'

/**
 * A Markdown link in agent output. A web link asks first in a popover anchored to the
 * link; Cmd-click (Ctrl-click off macOS) opens it right away. A local file opens in the
 * right sidebar's file viewer, and a link to a note opens that note there. Anything else, including a link still streaming in, is
 * plain text.
 */
export function MarkdownLink({
  href = '',
  children,
  siteIcon = true
}: ComponentProps<'a'> & {
  /** False when the surrounding layout already shows the site's icon, as the artifacts list does. */
  siteIcon?: boolean
}) {
  const noteId = noteHrefId(href)
  if (noteId) return <NoteLink noteId={noteId}>{children}</NoteLink>
  const filePath = fileHrefPath(href) ?? (isLocalHref(href) ? href : null)
  if (filePath !== null)
    return (
      <FileLink path={filePath} className="owlto-markdown-link owlto-markdown-file-link">
        {children}
      </FileLink>
    )
  if (!WEB_URL.test(href)) return <span className="owlto-markdown-link-text">{children}</span>
  return (
    <WebLink href={href} siteIcon={siteIcon}>
      {children}
    </WebLink>
  )
}

function WebLink({
  href,
  siteIcon,
  children
}: {
  href: string
  siteIcon: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  const anchorRef = useRef<HTMLAnchorElement | null>(null)
  const [point, setPoint] = useState<PopoverPoint | null>(null)
  const [copied, setCopied] = useState(false)
  // The host whose icon has loaded; a link whose href changes falls back to the globe.
  const [iconHost, setIconHost] = useState<string | null>(null)
  const hasIcon = iconHost !== null && iconHost === faviconHost(href)
  const open = point !== null
  const close = (refocus: boolean) => {
    setPoint(null)
    setCopied(false)
    if (refocus) anchorRef.current?.focus({ preventScroll: true })
  }
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    if (isMac() ? event.metaKey : event.ctrlKey) {
      close(false)
      openExternal(href)
      return
    }
    if (open) return close(false)
    // A keyboard press has no pointer position; anchor to the link's first line then.
    const rect = event.currentTarget.getClientRects()[0]
    setPoint(
      event.detail > 0 || !rect
        ? { x: event.clientX, y: event.clientY }
        : { x: rect.left + 1, y: rect.top + 1 }
    )
  }
  return (
    <>
      <a
        ref={anchorRef}
        href={href}
        className="owlto-markdown-link"
        data-owlto-web-link={hasIcon || undefined}
        data-open={open || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={onClick}
      >
        {siteIcon ? <SiteIcon href={href} onLoaded={setIconHost} /> : null}
        {children}
      </a>
      <AnchoredPopover
        anchor={anchorRef.current}
        point={point}
        open={open}
        onClose={(reason) => close(reason === 'escape')}
        label={t('link.title')}
        className="owlto-link-popover"
      >
        <div className="owlto-link-popover-head">
          <ExternalLinkIcon size={15} />
          <span>{t('link.title')}</span>
        </div>
        <div className="owlto-link-popover-url">{href}</div>
        <div className="owlto-link-popover-foot">
          <span className="owlto-link-popover-hint">
            {t(isMac() ? 'link.hintMac' : 'link.hintOther')}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2"
            onClick={() => {
              void navigator.clipboard.writeText(href).then(() => setCopied(true))
            }}
          >
            {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
            {t(copied ? 'copied' : 'link.copy')}
          </Button>
          <Button
            size="sm"
            className="h-7 px-2.5"
            data-autofocus
            onClick={() => {
              close(false)
              openExternal(href)
            }}
          >
            {t('link.open')}
          </Button>
        </div>
      </AnchoredPopover>
    </>
  )
}

/**
 * Streamdown components that route every Markdown link through {@link MarkdownLink}, and
 * make inline code that names a file open it in the file viewer.
 */
export const markdownLinkComponents = { a: MarkdownLink, inlineCode: InlineFileCode }

/**
 * The site's own icon, from the main process's favicon cache. The link keeps its globe
 * icon until this loads, and for good when the site has none.
 */
function SiteIcon({ href, onLoaded }: { href: string; onLoaded: (host: string | null) => void }) {
  const host = faviconHost(href)
  const [failedHost, setFailedHost] = useState<string | null>(null)
  if (!host || failedHost === host) return null
  return (
    <img
      key={host}
      src={faviconUrl(host)}
      alt=""
      aria-hidden
      draggable={false}
      className="owlto-markdown-web-link-icon"
      onLoad={() => onLoaded(host)}
      onError={() => {
        setFailedHost(host)
        onLoaded(null)
      }}
    />
  )
}
