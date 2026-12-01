import assert from 'node:assert/strict'
import test from 'node:test'
import {
  NEW_THREAD_DRAFT,
  savedDraft,
  threadDraftKey,
  useDraftStore,
  workerDraftKey
} from '../../src/renderer/src/router/drafts.ts'

const doc = (text) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
})
const file = (key) => ({
  key,
  name: `${key}.txt`,
  mimeType: 'text/plain',
  size: 1,
  preview: null,
  excerpt: null,
  state: 'ready',
  attachment: null
})

test.afterEach(() => useDraftStore.setState({ texts: {}, files: {} }))

test('each thread, the new thread, and each worker keep their own draft', () => {
  const store = useDraftStore.getState()
  assert.equal(threadDraftKey(undefined), NEW_THREAD_DRAFT)
  const a = threadDraftKey('a')
  const b = threadDraftKey('b')
  store.saveText(a, { doc: doc('for a'), cards: [] })
  store.saveText(NEW_THREAD_DRAFT, {
    doc: doc('a new thread'),
    cards: []
  })
  const chip = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'mention', attrs: { kind: 'worker', id: 'w2', label: 'Lint' } }]
      }
    ]
  }
  store.saveText(workerDraftKey('w1'), { doc: chip, cards: [] })
  store.updateFiles(b, (list) => [...list, file('notes')])

  assert.deepEqual(savedDraft(a)?.doc, doc('for a'))
  assert.deepEqual(savedDraft(NEW_THREAD_DRAFT)?.doc, doc('a new thread'))
  assert.deepEqual(savedDraft(workerDraftKey('w1'))?.doc, chip, 'mention chips stay in the doc')
  assert.equal(savedDraft(b), undefined, 'a draft with only files keeps no text')
  assert.deepEqual(
    useDraftStore.getState().files[b].map((f) => f.key),
    ['notes']
  )
  assert.equal(useDraftStore.getState().files[a], undefined)
})

test('a blank draft is dropped, and a send clears text and files', () => {
  const store = useDraftStore.getState()
  const key = threadDraftKey('a')
  store.saveText(key, {
    doc: doc('hello'),
    cards: [{ id: 'c', title: 'C' }]
  })
  store.updateFiles(key, (list) => [...list, file('one'), file('two')])
  store.saveText(key, { doc: null, cards: [] })
  assert.equal(savedDraft(key), undefined, 'erasing everything leaves nothing kept')

  store.saveText(key, { doc: doc('again'), cards: [] })
  store.updateFiles(key, (list) => list.filter((f) => f.key !== 'one'))
  assert.deepEqual(
    useDraftStore.getState().files[key].map((f) => f.key),
    ['two']
  )
  store.clear(key)
  assert.equal(savedDraft(key), undefined)
  assert.equal(useDraftStore.getState().files[key], undefined)
  assert.deepEqual(useDraftStore.getState(), {
    ...useDraftStore.getState(),
    texts: {},
    files: {}
  })
})
