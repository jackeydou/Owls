/** The few mdast fields this plugin reads; other node fields pass through untouched. */
type MdNode = { type: string; value?: string; children?: MdNode[] }

/**
 * Keeps a user's single line breaks, as chat does: a newline inside a paragraph becomes a
 * break instead of a space. The draft shows each line on its own, so the sent message should
 * too.
 */
export function remarkLineBreaks() {
  const visit = (node: MdNode) => {
    if (!node.children) return
    const next: MdNode[] = []
    for (const child of node.children) {
      if (child.type === 'text' && child.value?.includes('\n')) {
        child.value.split(/\r?\n/).forEach((value, index) => {
          if (index) next.push({ type: 'break' })
          if (value) next.push({ type: 'text', value })
        })
      } else {
        visit(child)
        next.push(child)
      }
    }
    node.children = next
  }
  return (tree: MdNode) => visit(tree)
}
