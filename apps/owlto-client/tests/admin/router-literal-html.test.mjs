import assert from 'node:assert/strict'
import test from 'node:test'
import { remarkLineBreaks } from '../../src/renderer/src/router/remark-line-breaks.ts'
import { remarkLiteralHtml } from '../../src/renderer/src/router/remark-literal-html.ts'

const text = (value) => ({ type: 'text', value })
const html = (value) => ({ type: 'html', value })
const run = (tree) => {
  remarkLiteralHtml()(tree)
  return tree
}

test('block HTML such as an svg stays as the text typed', () => {
  const svg = '<svg viewBox="0 0 16 16">\n  <path d="M8 4.5 Z"/>\n</svg>'
  const tree = run({ type: 'root', children: [html(svg)] })
  assert.deepEqual(tree.children, [{ type: 'paragraph', children: [text(svg)] }])
})

test('inline HTML stays text inside its paragraph', () => {
  const tree = run({
    type: 'root',
    children: [{ type: 'paragraph', children: [text('a '), html('<b>'), text('x'), html('</b>')] }]
  })
  assert.deepEqual(tree.children[0].children, [text('a '), text('<b>'), text('x'), text('</b>')])
})

test('HTML inside a quote or list item becomes its own paragraph', () => {
  const tree = run({
    type: 'root',
    children: [{ type: 'blockquote', children: [html('<div>hi</div>')] }]
  })
  assert.deepEqual(tree.children[0].children, [
    { type: 'paragraph', children: [text('<div>hi</div>')] }
  ])
})

test('typed line breaks in block HTML stay line breaks', () => {
  const tree = run({ type: 'root', children: [html('<svg>\n</svg>')] })
  remarkLineBreaks()(tree)
  assert.deepEqual(tree.children[0].children, [text('<svg>'), { type: 'break' }, text('</svg>')])
})
