import assert from 'node:assert/strict'
import test from 'node:test'
import { mentionHrefIndex, remarkMentions } from '../../src/renderer/src/router/remark-mentions.ts'

const text = (value) => ({ type: 'text', value })
const paragraph = (...children) => ({ type: 'root', children: [{ type: 'paragraph', children }] })
const run = (chips, tree, value) => {
  remarkMentions(chips)()(tree, { value })
  return tree.children[0].children
}
const chip = (kind, id, label) => ({ kind, id, label })
/** What a paragraph reads as: text as typed, chips as their index. */
const shape = (nodes) =>
  nodes.map((n) =>
    n.type === 'link' ? mentionHrefIndex(n.url) : n.type === 'text' ? n.value : n.type
  )

test('each chip shows where it was typed, in order', () => {
  const chips = [
    chip('card', 'c1', 'Plan'),
    chip('agent', 'cursor', 'Cursor'),
    chip('agent', 'codex', 'Codex')
  ]
  const source = '@Plan ask @Cursor and @Codex to help'
  assert.deepEqual(shape(run(chips, paragraph(text(source)), source)), [
    0,
    ' ask ',
    1,
    ' and ',
    2,
    ' to help'
  ])
})

test('a label in code stays code and does not hold back later chips', () => {
  const chips = [chip('agent', 'cursor', 'Cursor'), chip('worker', 'w1', 'Fix login')]
  const source = 'see `@Cursor`, then ask @Fix login'
  const tree = paragraph(
    text('see '),
    { type: 'inlineCode', value: '@Cursor' },
    text(', then ask @Fix login')
  )
  assert.deepEqual(shape(run(chips, tree, source)), ['see ', 'inlineCode', ', then ask ', 1])
})

test('the same label typed by hand after its chip stays text', () => {
  const chips = [chip('agent', 'codex', 'Codex')]
  const source = '@Codex, not @Codex'
  assert.deepEqual(shape(run(chips, paragraph(text(source)), source)), [0, ', not @Codex'])
})

test('only mention links point at a chip', () => {
  assert.equal(mentionHrefIndex('#owlto-mention:3'), 3)
  assert.equal(mentionHrefIndex('#owlto-mention:x'), null)
  assert.equal(mentionHrefIndex('https://example.com'), null)
})
