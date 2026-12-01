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
  store.saveText(a, { doc: doc('for a'), mentionId: null, agent: null, cards: [] })
  store.saveText(NEW_THREAD_DRAFT, {
    doc: doc('a new thread'),
    mentionId: null,
    agent: null,
    cards: []
  })
  store.saveText(workerDraftKey('w1'), { doc: null, mentionId: 'w1', agent: null, cards: [] })
  store.updateFiles(b, (list) => [...list, file('notes')])

  assert.deepEqual(savedDraft(a)?.doc, doc('for a'))
  assert.deepEqual(savedDraft(NEW_THREAD_DRAFT)?.doc, doc('a new thread'))
  assert.equal(savedDraft(workerDraftKey('w1'))?.mentionId, 'w1')
  assert.equal(savedDraft(b), undefined, 'a draft with only files keeps no text')
  assert.deepEqual(
    useDraftStore.getState().files[b].map((f) => f.key),
    ['notes']
  )
  assert.equal(useDraftStore.getState().files[a], undefined)
})

test('a draft that only picked an agent is kept', () => {
  const key = threadDraftKey('agent-only')
  useDraftStore.getState().saveText(key, { doc: null, mentionId: null, agent: 'cursor', cards: [] })
  assert.equal(savedDraft(key)?.agent, 'cursor')
  useDraftStore.getState().clear(key)
})

test('a blank draft is dropped, and a send clears text and files', () => {
  const store = useDraftStore.getState()
  const key = threadDraftKey('a')
  store.saveText(key, {
    doc: doc('hello'),
    mentionId: null,
    agent: null,
    cards: [{ id: 'c', title: 'C' }]
  })
  store.updateFiles(key, (list) => [...list, file('one'), file('two')])
  store.saveText(key, { doc: null, mentionId: null, agent: null, cards: [] })
  assert.equal(savedDraft(key), undefined, 'erasing everything leaves nothing kept')

  store.saveText(key, { doc: doc('again'), mentionId: null, agent: null, cards: [] })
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
