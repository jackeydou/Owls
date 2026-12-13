/** The few mdast fields this plugin reads; other node fields pass through untouched. */
type MdNode = { type: string; value?: string; children?: MdNode[] }

/** Node types whose children are inline content, where a text node may stand on its own. */
const INLINE_PARENTS = new Set([
  'paragraph',
  'heading',
  'emphasis',
  'strong',
  'delete',
  'link',
  'linkReference',
  'tableCell'
])

/**
 * Shows raw HTML in a user's message as the text they typed. Streamdown would otherwise parse
 * it and sanitize it, so tags outside its allowlist, such as an `<svg>`, vanish and leave only
 * their blank lines behind. Block HTML becomes a paragraph of text, inline HTML becomes text.
 * Run it before `remarkLineBreaks` so the typed line breaks stay.
 */
export function remarkLiteralHtml() {
  const visit = (node: MdNode) => {
    if (!node.children) return
    const inline = INLINE_PARENTS.has(node.type)
    node.children = node.children.map((child) => {
      if (child.type !== 'html') {
        visit(child)
        return child
      }
      const text: MdNode = { type: 'text', value: child.value ?? '' }
      return inline ? text : { type: 'paragraph', children: [text] }
    })
  }
  return (tree: MdNode) => visit(tree)
}
