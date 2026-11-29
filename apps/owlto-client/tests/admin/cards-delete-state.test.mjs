import assert from 'node:assert/strict'
import test from 'node:test'
import {
  askDeleting,
  noticeParts,
  pruneDeleting,
  settleDeleting
} from '../../src/renderer/src/cards/delete-state.ts'

const keys = (deleting) => noticeParts(deleting).map((part) => part.key)
const live = (...ids) => new Set(ids)

test('a refresh that finds an untried note gone keeps the warning about board places', () => {
  const asked = askDeleting(['a', 'b'])
  // A went to the Trash but its board places could not be cleared; B was not tried.
  const settled = settleDeleting(asked.cardIds, {
    trashed: ['a'],
    stopped: { reason: 'unrecorded', cardIds: ['a'] },
    untried: ['b']
  })
  assert.deepEqual(settled.cardIds, ['b'])
  // The refresh that follows the reply finds B moved out of the notes folder meanwhile.
  const refreshed = pruneDeleting(settled, live('c'))
  assert.deepEqual(refreshed.cardIds, [], 'nothing is left to try')
  assert.deepEqual(noticeParts(refreshed), [
    { key: 'cards.deleteMoved', count: 1 },
    { key: 'cards.deleteUnrecorded', count: 1 },
    { key: 'cards.deleteGone', count: 1 }
  ])
  assert.deepEqual(
    pruneDeleting(refreshed, live('c')),
    refreshed,
    'a later refresh changes nothing'
  )
})

test('a failed move keeps its reason when a refresh drops another note', () => {
  const settled = settleDeleting(['a', 'b', 'c'], {
    trashed: ['a'],
    stopped: { reason: 'failed', cardIds: ['b'], code: 'EACCES' },
    untried: ['c']
  })
  const refreshed = pruneDeleting(settled, live('b'))
  assert.deepEqual(refreshed.cardIds, ['b'])
  assert.deepEqual(noticeParts(refreshed), [
    { key: 'cards.deleteMoved', count: 1 },
    { key: 'cards.deleteFailedCode', code: 'EACCES' },
    { key: 'cards.deleteGone', count: 1 },
    { key: 'cards.deleteLeft', count: 1 }
  ])
})

test('notes gone before or after a refusal for gone notes are counted once, together', () => {
  const settled = settleDeleting(['a', 'b', 'c'], {
    trashed: [],
    stopped: { reason: 'missing', cardIds: ['a'] },
    untried: ['b', 'c']
  })
  const refreshed = pruneDeleting(settled, live('c'))
  assert.deepEqual(keys(refreshed), ['cards.deleteGone', 'cards.deleteNothing'])
  assert.equal(noticeParts(refreshed)[0].count, 2)
})

test('notes that vanish before the user confirms are reported, and a new try starts clean', () => {
  const pruned = pruneDeleting(askDeleting(['a', 'b']), live('a'))
  assert.deepEqual(pruned.cardIds, ['a'])
  assert.deepEqual(noticeParts(pruned), [
    { key: 'cards.deleteGone', count: 1 },
    { key: 'cards.deleteNothing', count: 1 }
  ])
  const ended = pruneDeleting(pruned, live())
  assert.deepEqual(ended.cardIds, [])
  assert.deepEqual(keys(ended), ['cards.deleteGone', 'cards.deleteNothingDone'])
  assert.equal(noticeParts(ended)[0].count, 2)
  assert.equal(settleDeleting(['a'], { trashed: ['a'], stopped: null, untried: [] }), null)
})

test('a running delete is not pruned', () => {
  const running = { ...askDeleting(['a']), pending: true }
  assert.equal(pruneDeleting(running, live()), running)
})
