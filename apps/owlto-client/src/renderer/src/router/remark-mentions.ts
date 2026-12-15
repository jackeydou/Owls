import type { MentionChip } from '@owlto/sdk/shared/mentions'

/**
 * A chip leaves the Markdown tree as a link to `#owlto-mention:<index>`, its place in the
 * message's chip list. Streamdown's link hardening leaves hash links alone, and UserText
 * renders these links as chips.
 */
const MENTION_HREF_PREFIX = '#owlto-mention:'

/** The chip index a rewritten link points at, or null for any other link. */
export function mentionHrefIndex(href: string): number | null {
  if (!href.startsWith(MENTION_HREF_PREFIX)) return null
  const index = Number(href.slice(MENTION_HREF_PREFIX.length))
  return Number.isInteger(index) && index >= 0 ? index : null
}

/** The few mdast fields this plugin reads and writes; other fields pass through untouched. */
type MdNode = { type: string; value?: string; url?: string; children?: MdNode[] }

/** Text inside these stays as typed: a chip never lands in code or inside another link. */
const KEEP = new Set(['link', 'linkReference', 'inlineCode', 'code', 'html', 'definition'])

/**
 * Turns each chip's `@label` back into a chip where it was typed. Chips are matched in order,
 * one occurrence each, so the same label typed by hand stays text. Streamdown renders each
 * block on its own, so a chip whose `@label` is not in this block is left out of its queue.
 */
export function remarkMentions(chips: MentionChip[]) {
  return () => (tree: MdNode, file: { value?: unknown }) => {
    const source = typeof file.value === 'string' ? file.value : ''
    const queue = chips.flatMap((chip, index) =>
      source.includes(`@${chip.label}`) ? [{ needle: `@${chip.label}`, index }] : []
    )
    let next = 0
    const split = (value: string): MdNode[] => {
      const parts: MdNode[] = []
      let rest = value
      while (next < queue.length) {
        // The next chip in order that this text holds. Chips before it whose label only sits
        // in code or another link never match, and are passed over.
        const found = queue
          .slice(next)
          .map((item, offset) => ({ ...item, offset, at: rest.indexOf(item.needle) }))
          .filter((item) => item.at >= 0)
          .sort((a, b) => a.at - b.at || a.offset - b.offset)[0]
        if (!found) break
        if (found.at) parts.push({ type: 'text', value: rest.slice(0, found.at) })
        parts.push({
          type: 'link',
          url: `${MENTION_HREF_PREFIX}${found.index}`,
          children: [{ type: 'text', value: found.needle }]
        })
        rest = rest.slice(found.at + found.needle.length)
        next += found.offset + 1
      }
      if (rest) parts.push({ type: 'text', value: rest })
      return parts
    }
    const visit = (node: MdNode) => {
      if (!node.children || KEEP.has(node.type)) return
      node.children = node.children.flatMap((child) => {
        if (child.type === 'text' && child.value && next < queue.length) return split(child.value)
        visit(child)
        return [child]
      })
    }
    if (queue.length) visit(tree)
  }
}
