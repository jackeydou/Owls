/**
 * Rules for TeX spans in Markdown, shared by rendered messages and notes and the note
 * editor, so a formula reads the same in each.
 */

const SPACE = /\s/
const DIGIT = /\d/

/**
 * Pandoc's rule for a single-dollar span: the body is not empty, does not start or end
 * with a space, and the closing `$` is not followed by a digit. So `$x^2$` is math, while
 * `$5 and $10` and `costs $5 or $` are not.
 */
export function isInlineTex(body: string, after: string): boolean {
  if (!body) return false
  if (SPACE.test(body[0]) || SPACE.test(body[body.length - 1])) return false
  return !DIGIT.test(after)
}

type Point = { offset?: number }
type MathNode = {
  type: string
  value?: string
  position?: { start: Point; end: Point }
  data?: unknown
  children?: MathNode[]
}

const sourceOf = (node: MathNode, source: string) => {
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  return start === undefined || end === undefined ? null : { raw: source.slice(start, end), end }
}

/** `$$x$$` alone in a paragraph, which most editors show as a display formula. */
function loneDisplay(node: MathNode, source: string): MathNode | null {
  if (node.type !== 'paragraph') return null
  const parts = (node.children ?? []).filter(
    (child) => !(child.type === 'text' && !child.value?.trim())
  )
  const only = parts.length === 1 ? parts[0] : null
  if (only?.type !== 'inlineMath' || !sourceOf(only, source)?.raw.startsWith('$$')) return null
  const value = only.value ?? ''
  // The same shape mdast-util-math gives a fenced `$$` block.
  return {
    type: 'math',
    value,
    position: node.position,
    data: {
      hName: 'pre',
      hChildren: [
        {
          type: 'element',
          tagName: 'code',
          properties: { className: ['language-math', 'math-display'] },
          children: [{ type: 'text', value }]
        }
      ]
    }
  }
}

function walk(node: MathNode, source: string): void {
  const children = node.children
  if (!children) return
  for (let i = 0; i < children.length; i++) {
    const child = children[i]
    const display = loneDisplay(child, source)
    if (display) {
      children[i] = display
      continue
    }
    walk(child, source)
    if (child.type !== 'inlineMath') continue
    const span = sourceOf(child, source)
    if (!span || span.raw.startsWith('$$')) continue
    if (isInlineTex(span.raw.slice(1, -1), source.charAt(span.end))) continue
    children[i] = { type: 'text', value: span.raw }
  }
}

/**
 * Puts single-dollar spans that fail `isInlineTex` back as the text that was written, and
 * shows a lone `$$x$$` paragraph as a display formula.
 */
export function remarkMathSpans() {
  return (tree: MathNode, file: { value?: unknown }) => {
    if (typeof file.value === 'string') walk(tree, file.value)
  }
}
