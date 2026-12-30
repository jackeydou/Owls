import assert from 'node:assert/strict'
import test from 'node:test'
import { splitAtReport } from '../../src/renderer/src/router/worker-fold.ts'

const item = (id, kind = 'assistant', text = id) => ({
  id,
  kind,
  status: 'completed',
  text,
  detail: '',
  turnId: null
})
const worker = (options) => ({
  report: { status: 'done', summary: 'Fixed.', artifacts: [] },
  status: 'reported',
  ...options
})
const isReport = (i) => i.text.startsWith('{')
const ids = (items) => items.map((i) => i.id)

test('a follow-up turn keeps everything up to the report folded', () => {
  const items = [
    item('u1', 'user'),
    item('c1', 'command'),
    item('a1'),
    item('u2', 'user'),
    item('c2', 'command')
  ]
  for (const status of ['running', 'starting', 'queued', 'stopped', 'failed']) {
    const split = splitAtReport(worker({ status, reportedThrough: 'a1' }), items, isReport)
    assert.equal(split.report?.summary, 'Fixed.', status)
    assert.deepEqual(ids(split.before), ['u1', 'c1', 'a1'], status)
    assert.deepEqual(ids(split.after), ['u2', 'c2'], status)
  }
})

test('a final-message report is shown once, as the report', () => {
  const items = [
    item('u1', 'user'),
    item('r1', 'assistant', '{"status":"done"}'),
    item('u2', 'user')
  ]
  const split = splitAtReport(worker({ status: 'running', reportedThrough: 'r1' }), items, isReport)
  assert.deepEqual(ids(split.before), ['u1'])
  assert.equal(split.reportItem?.id, 'r1')
  assert.deepEqual(ids(split.after), ['u2'])
})

test('workers without a boundary fold only while they rest on the report', () => {
  const items = [item('u1', 'user'), item('a1')]
  const resting = splitAtReport(worker({ status: 'idle' }), items, isReport)
  assert.deepEqual(ids(resting.before), ['u1', 'a1'])
  assert.deepEqual(resting.after, [])
  const running = splitAtReport(worker({ status: 'running' }), items, isReport)
  assert.equal(running.report, null)
  assert.deepEqual(ids(running.after), ['u1', 'a1'])
  const none = splitAtReport(worker({ report: null, status: 'running' }), items, isReport)
  assert.equal(none.report, null)
  assert.deepEqual(ids(none.after), ['u1', 'a1'])
})
