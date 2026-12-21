import assert from 'node:assert/strict'
import test from 'node:test'
import { createMathPlugin } from '@streamdown/math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { isInlineTex, remarkMathSpans } from '../../src/renderer/src/app/math-spans.ts'

const parseRoot = (markdown) => {
  const processor = unified()
    .use(remarkParse)
    .use([createMathPlugin({ singleDollarTextMath: true }).remarkPlugin])
  const tree = processor.parse(markdown)
  remarkMathSpans()(tree, { value: markdown })
  return tree
}
const parse = (markdown) => parseRoot(markdown).children[0].children

test('single-dollar spans follow the Pandoc rule', () => {
  assert.equal(isInlineTex('x^2', ' '), true)
  assert.equal(isInlineTex('5 and ', '1'), false)
  assert.equal(isInlineTex(' x', ''), false)
  assert.equal(isInlineTex('x', '0'), false)
  assert.equal(isInlineTex('', ''), false)
})

test('inline math stays math', () => {
  const nodes = parse('Area is $\\pi r^2$ here.')
  assert.deepEqual(
    nodes.map((node) => node.type),
    ['text', 'inlineMath', 'text']
  )
  assert.equal(nodes[1].value, '\\pi r^2')
})

test('prices go back to the text typed', () => {
  const nodes = parse('Input costs $0.12 and output $0.40 per call.')
  assert.ok(nodes.every((node) => node.type === 'text'))
  assert.equal(
    nodes.map((node) => node.value).join(''),
    'Input costs $0.12 and output $0.40 per call.'
  )
})

test('a lone $$…$$ paragraph shows as a display formula', () => {
  const [node] = parseRoot('$$E = mc^2$$').children
  assert.equal(node.type, 'math')
  assert.equal(node.value, 'E = mc^2')
  assert.deepEqual(node.data.hChildren[0].properties.className, ['language-math', 'math-display'])
  const [inline] = parse('so $$x$$ inline').filter((n) => n.type === 'inlineMath')
  assert.deepEqual(inline.data.hProperties.className, ['language-math', 'math-inline'])
})
