import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cleanTag,
  completeTag,
  fitCount,
  rowTags,
  tagCounts,
  tagSuggestions,
  typedTag
} from '../../src/renderer/src/cards/tags.ts'

const card = (tags) => ({ tags })

test('tags are counted and listed most used first, then by name', () => {
  assert.deepEqual(tagCounts([card(['b', 'a']), card(['b']), card(['c'])]), [
    { tag: 'b', notes: 2 },
    { tag: 'a', notes: 1 },
    { tag: 'c', notes: 1 }
  ])
})

test('the row keeps room for the more button only when something is left out', () => {
  assert.equal(fitCount([50, 50, 50], 162, 6, 40), 3, 'everything fits without the button')
  assert.equal(fitCount([50, 50, 50], 150, 6, 40), 1, 'the button takes the room of one chip')
  assert.equal(fitCount([200], 100, 6, 40), 0)
})

test('a picked tag the row would hide moves to its front', () => {
  const fits = (order) => (order[0] === 'd' ? 2 : 3)
  const tags = ['a', 'b', 'c', 'd', 'e']
  assert.deepEqual(rowTags(tags, null, fits), ['a', 'b', 'c'])
  assert.deepEqual(rowTags(tags, 'b', fits), ['a', 'b', 'c'], 'a shown pick stays in place')
  assert.deepEqual(rowTags(tags, 'd', fits), ['d', 'a'])
  assert.deepEqual(
    rowTags(tags, 'd', () => 0),
    ['d'],
    'the pick shows even when nothing else fits'
  )
})

test('the editor completes the tag at the caret with existing tags, prefix matches first', () => {
  const counts = [
    { tag: '多插件评测', notes: 1 },
    { tag: '评测', notes: 4 },
    { tag: 'Harbor', notes: 4 }
  ]
  const text = 'Harbor 评'
  const range = typedTag(text, text.length)
  assert.deepEqual(range, { start: 7, end: 8, query: '评' })
  assert.deepEqual(
    tagSuggestions(range.query, counts, ['Harbor']).map((c) => c.tag),
    ['评测', '多插件评测']
  )
  assert.deepEqual(
    tagSuggestions('评测', counts, []).map((c) => c.tag),
    ['多插件评测'],
    'an exact match is not offered'
  )
  assert.deepEqual(tagSuggestions('har', counts, ['Harbor']), [], 'tags on the note stay out')
  assert.deepEqual(tagSuggestions('  ', counts, []), [])
  assert.deepEqual(completeTag(text, range, '评测'), { text: 'Harbor 评测 ', caret: 10 })
  assert.deepEqual(typedTag('#auth, x', 3), { start: 0, end: 5, query: 'au' })
  assert.equal(cleanTag('  ##Agent '), 'Agent')
})
