import { isLocalHref } from '@owlto/sdk/shared/file-preview'
import { noteIdFromUrl } from '@owlto/sdk/shared/note-links'
import { defaultRemarkPlugins } from 'streamdown'
import { remarkMathSpans } from '../app/math-spans'

/**
 * Local file links leave the Markdown tree as `#owlto-file:<path>`. Streamdown's link
 * hardening blocks a bare relative target such as `src/a.ts` (it shows "[blocked]") and
 * rewrites absolute ones, but leaves hash links alone; MarkdownLink reads the path back.
 */
export const FILE_HREF_PREFIX = '#owlto-file:'

export const fileHref = (path: string) => `${FILE_HREF_PREFIX}${encodeURIComponent(path)}`

/** The path a rewritten link points at, or null for any other link. */
export function fileHrefPath(href: string): string | null {
  if (!href.startsWith(FILE_HREF_PREFIX)) return null
  try {
    return decodeURIComponent(href.slice(FILE_HREF_PREFIX.length))
  } catch {
    return null
  }
}

/** Note links leave the tree as `#owlto-note:<id>`, for the same reason: hardening blocks `owlto:`. */
export const NOTE_HREF_PREFIX = '#owlto-note:'

/** The note id a rewritten (or a plain `owlto://note/…`) link points at. */
export function noteHrefId(href: string): string | null {
  if (href.startsWith(NOTE_HREF_PREFIX))
    return noteIdFromUrl(`owlto://note/${href.slice(NOTE_HREF_PREFIX.length)}`)
  return noteIdFromUrl(href)
}

type MarkdownNode = { type: string; url?: string; children?: MarkdownNode[] }

function rewrite(node: MarkdownNode): void {
  if ((node.type === 'link' || node.type === 'definition') && node.url) {
    const noteId = noteIdFromUrl(node.url)
    if (noteId) node.url = `${NOTE_HREF_PREFIX}${noteId}`
    else if (isLocalHref(node.url)) node.url = fileHref(node.url)
  }
  for (const child of node.children ?? []) rewrite(child)
}

/** The remark plugin that marks local file and note links before hardening runs. */
function remarkFileLinks() {
  return (tree: MarkdownNode) => rewrite(tree)
}

/** Streamdown's own remark plugins, the file link rewrite, then the math span rules. */
export const markdownRemarkPlugins = [
  ...Object.values(defaultRemarkPlugins),
  remarkFileLinks,
  remarkMathSpans
]
