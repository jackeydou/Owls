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

test('settled deletes preserve unrecorded, failed, and missing notices across refreshes', () => {
  const cases = [
    {
      ids: ['a', 'b'],
      result: { trashed: ['a'], stopped: { reason: 'unrecorded', cardIds: ['a'] }, untried: ['b'] },
      settledIds: ['b'],
      after: live('c'),
      remaining: [],
      parts: [
        { key: 'cards.deleteMoved', count: 1 },
        { key: 'cards.deleteUnrecorded', count: 1 },
        { key: 'cards.deleteGone', count: 1 }
      ]
    },
    {
      ids: ['a', 'b', 'c'],
      result: {
        trashed: ['a'],
        stopped: { reason: 'failed', cardIds: ['b'], code: 'EACCES' },
        untried: ['c']
      },
      settledIds: ['b', 'c'],
      after: live('b'),
      remaining: ['b'],
      parts: [
        { key: 'cards.deleteMoved', count: 1 },
        { key: 'cards.deleteFailedCode', code: 'EACCES' },
        { key: 'cards.deleteGone', count: 1 },
        { key: 'cards.deleteLeft', count: 1 }
      ]
    },
    {
      ids: ['a', 'b', 'c'],
      result: { trashed: [], stopped: { reason: 'missing', cardIds: ['a'] }, untried: ['b', 'c'] },
      settledIds: ['b', 'c'],
      after: live('c'),
      remaining: ['c'],
      parts: [
        { key: 'cards.deleteGone', count: 2 },
        { key: 'cards.deleteNothing', count: 1 }
      ]
    }
  ]
  for (const c of cases) {
    const settled = settleDeleting(askDeleting(c.ids).cardIds, c.result)
    assert.deepEqual(settled.cardIds, c.settledIds)
    const refreshed = pruneDeleting(settled, c.after)
    assert.deepEqual(refreshed.cardIds, c.remaining)
    assert.deepEqual(noticeParts(refreshed), c.parts)
    assert.deepEqual(pruneDeleting(refreshed, c.after), refreshed)
  }
})

test('pre-confirm pruning counts vanished notes, ignores running deletes, and clears on full success', () => {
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
  const running = { ...askDeleting(['a']), pending: true }
  assert.equal(pruneDeleting(running, live()), running)
})
