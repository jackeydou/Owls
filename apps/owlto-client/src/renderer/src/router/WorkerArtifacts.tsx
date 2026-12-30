import { faviconHost, faviconUrl } from '@owlto/sdk/shared/favicons'
import type { WorkerReport } from '@owlto/sdk/shared/router'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import {
  ChevronRightIcon,
  FileIcon,
  GlobeIcon,
  MiniappIcon,
  PaletteIcon,
  ScrollTextIcon
} from '@renderer/components/ui/icons'
import { useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Streamdown } from 'streamdown'
import { MarkdownLink, markdownLinkComponents } from '../app/MarkdownLink'
import { mermaidRenderer } from '../app/MermaidDiagram'
import { math } from '../app/markdown-math'
import { FileBaseContext, FileLink } from '../files/FileLink'
import { markdownRemarkPlugins } from '../files/remark-file-links'
import { useFilesStore } from '../files/store'
import { useMiniappOpen } from '../miniapps/use-miniapps'
import { useScopeDevice } from '../remote/device-scope'

type Artifact = WorkerReport['artifacts'][number]

/** Notes longer than this, or with more than one line, start folded to a few lines. */
const NOTE_FOLD_LENGTH = 160

/** A file's name, and the folder it is in when that is safe to show. */
function filePath(ref: string, projectPath: string): { name: string; folder: string } {
  const path = ref.trim().replace(/^file:\/\//, '')
  const parts = path.split(/[\\/]/)
  const name = parts.at(-1) || path
  // A path outside the project may be private, so only its name is shown (RFC section 6).
  if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) {
    if (!path.startsWith(`${projectPath}/`)) return { name, folder: '' }
    return { name, folder: path.slice(projectPath.length + 1, -name.length).replace(/[\\/]$/, '') }
  }
  return { name, folder: parts.slice(0, -1).join('/') }
}

const notePlugins = { math, renderers: [mermaidRenderer] }

/** A URL without its scheme, as a reference list would print it. */
const urlLabel = (ref: string) => ref.replace(/^https?:\/\//i, '').replace(/\/$/, '')

/** A note is Markdown the worker wrote, so it is rendered, and folded when long. */
function NoteArtifact({ text }: { text: string }) {
  const { t } = useTranslation()
  const long = text.length > NOTE_FOLD_LENGTH || text.includes('\n')
  const [open, setOpen] = useState(false)
  return (
    <div className="worker-artifact-note">
      <div
        className="owlto-markdown markdown-body worker-artifact-note-body"
        data-folded={long && !open ? '' : undefined}
      >
        <Streamdown
          plugins={notePlugins}
          controls={false}
          components={markdownLinkComponents}
          remarkPlugins={markdownRemarkPlugins}
        >
          {text}
        </Streamdown>
      </div>
      {long ? (
        <button
          type="button"
          className="worker-artifact-more"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <ChevronRightIcon size={12} />
          {t(open ? 'worker.artifactLess' : 'worker.artifactMore')}
        </button>
      ) : null}
    </div>
  )
}

/** A reported file: its name opens it in the file viewer, with its folder beside it. */
function FileArtifact({ entry, projectPath }: { entry: Artifact; projectPath: string }) {
  const { name, folder } = filePath(entry.ref, projectPath)
  return (
    <span className="worker-artifact-ref">
      <FileLink path={entry.ref.trim()} className="worker-artifact-name">
        {name}
      </FileLink>
      {folder ? <span className="worker-artifact-folder">{folder}</span> : null}
    </span>
  )
}

/**
 * A preview the worker made for the user: its title, its format, and a button that opens it
 * rendered in the file viewer, which can switch to its source.
 */
function PreviewArtifactEntry({ entry }: { entry: Extract<Artifact, { kind: 'preview' }> }) {
  const { t } = useTranslation()
  const base = useContext(FileBaseContext)
  const openFile = useFilesStore((s) => s.openFile)
  const device = useScopeDevice()
  return (
    <span className="worker-artifact-ref worker-artifact-preview">
      <span className="worker-artifact-name">{entry.title}</span>
      <span className="worker-artifact-format">{t(`worker.previewFormat.${entry.format}`)}</span>
      <Button
        variant="outline"
        size="sm"
        className="worker-artifact-open"
        aria-label={t('worker.openPreviewLabel', { title: entry.title })}
        onClick={() => openFile({ ref: entry.ref, base }, device)}
      >
        {t('worker.openPreview')}
      </Button>
    </span>
  )
}

/**
 * A mini app the worker made: its name and a button that builds it and opens its window. A
 * failed build shows its log under the entry until the next try.
 */
function AppArtifactEntry({ entry }: { entry: Extract<Artifact, { kind: 'app' }> }) {
  const { t } = useTranslation()
  const { failure, open } = useMiniappOpen(
    entry.ref,
    t('miniapps.openFailed', { name: entry.title })
  )
  return (
    <span className="worker-artifact-ref worker-artifact-preview">
      <span className="worker-artifact-name">{entry.title}</span>
      <span className="worker-artifact-format">{t('worker.appFormat')}</span>
      <ActionButton
        variant="outline"
        size="sm"
        className="worker-artifact-open"
        aria-label={t('worker.openAppLabel', { title: entry.title })}
        onAction={open}
      >
        {t('worker.openApp')}
      </ActionButton>
      {failure ? (
        <pre className="worker-artifact-failure" role="alert">
          {failure}
        </pre>
      ) : null}
    </span>
  )
}

function ArtifactBody({ entry, projectPath }: { entry: Artifact; projectPath: string }) {
  if (entry.kind === 'preview') return <PreviewArtifactEntry entry={entry} />
  if (entry.kind === 'app') return <AppArtifactEntry entry={entry} />
  if (entry.kind === 'note') return <NoteArtifact text={entry.ref} />
  if (entry.kind === 'url')
    return (
      <span className="worker-artifact-ref">
        <MarkdownLink href={entry.ref.trim()} siteIcon={false}>
          {urlLabel(entry.ref.trim())}
        </MarkdownLink>
      </span>
    )
  return <FileArtifact entry={entry} projectPath={projectPath} />
}

/**
 * A link's kind mark: the site's own icon once it loads, the globe until then and for
 * good when the site has none.
 */
function SiteKindIcon({ href, label }: { href: string; label: string }) {
  const host = faviconHost(href)
  const [state, setState] = useState<{ host: string; loaded: boolean } | null>(null)
  const current = state?.host === host ? state : null
  const failed = current !== null && !current.loaded
  return (
    <span className="worker-artifact-site" role="img" aria-label={label}>
      {current?.loaded ? null : <GlobeIcon size={14} aria-hidden />}
      {host && !failed ? (
        <img
          key={host}
          src={faviconUrl(host)}
          alt=""
          aria-hidden
          draggable={false}
          data-loaded={current?.loaded || undefined}
          onLoad={() => setState({ host, loaded: true })}
          onError={() => setState({ host, loaded: false })}
        />
      ) : null}
    </span>
  )
}

const ICONS = {
  file: FileIcon,
  url: GlobeIcon,
  note: ScrollTextIcon,
  preview: PaletteIcon,
  app: MiniappIcon
} as const

/**
 * What a worker's report points at, set like a paper's references: a numbered
 * list under a rule, each entry marked by its kind.
 */
export function WorkerArtifacts({
  artifacts,
  projectPath
}: {
  artifacts: WorkerReport['artifacts']
  projectPath: string
}) {
  const { t } = useTranslation()
  if (!artifacts.length) return null
  return (
    <section className="worker-artifacts" aria-label={t('worker.artifacts')}>
      <h3>
        {t('worker.artifacts')}
        <span>{artifacts.length}</span>
      </h3>
      <ol>
        {artifacts.map((entry, index) => {
          const Icon = ICONS[entry.kind]
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: a report's artifacts never reorder, and two may be equal
            <li key={index} className="worker-artifact" data-kind={entry.kind}>
              <span className="worker-artifact-index" aria-hidden>
                {index + 1}
              </span>
              {entry.kind === 'url' ? (
                <SiteKindIcon
                  href={entry.ref.trim()}
                  label={t(`worker.artifactKind.${entry.kind}`)}
                />
              ) : (
                <Icon size={14} aria-label={t(`worker.artifactKind.${entry.kind}`)} />
              )}
              <ArtifactBody entry={entry} projectPath={projectPath} />
            </li>
          )
        })}
      </ol>
    </section>
  )
}
