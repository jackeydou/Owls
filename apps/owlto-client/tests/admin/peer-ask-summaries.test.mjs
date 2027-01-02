import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { peerAskSummaries } = require('../../out/main/app/runtime.js')

const NOW = new Date('2026-12-06T12:00:00.000Z')
const ago = (minutes) => new Date(NOW.getTime() - minutes * 60_000).toISOString()

function ask(id, options = {}) {
  return {
    id,
    direction: 'out',
    deviceId: 'dv_b',
    routerId: 'r-a',
    status: 'running',
    title: 'Ship the build',
    projectId: null,
    workers: [],
    createdAt: ago(10),
    updatedAt: ago(10),
    ...options
  }
}

test('peerAskSummaries keeps open and recent asks, newest 40, oldest first', () => {
  const rows = [
    {
      ...ask('open-old', { status: 'approval', updatedAt: ago(60 * 48), createdAt: ago(60 * 48) }),
      text: 'Wait\nmore'
    },
    {
      ...ask('done-old', { status: 'done', updatedAt: ago(60 * 30), createdAt: ago(60 * 30) }),
      text: 'Old'
    },
    {
      ...ask('done-new', {
        status: 'done',
        updatedAt: ago(30),
        createdAt: ago(40),
        workers: ['z', 'a']
      }),
      text: `  \n${'x'.repeat(100)}`
    }
  ]
  const summaries = peerAskSummaries(rows, NOW)
  assert.deepEqual(
    summaries.map((s) => s.id),
    ['open-old', 'done-new']
  )
  assert.equal(summaries[0].title, 'Wait')
  assert.equal(summaries[1].title.length, 80)
  assert.ok(summaries[1].title.endsWith('…'))
  assert.deepEqual(summaries[1].workers, ['a', 'z'])
  assert.equal('text' in summaries[0], false)
  const many = Array.from({ length: 50 }, (_, i) => ({
    ...ask(`a${String(i).padStart(2, '0')}`, { createdAt: ago(100 - i) }),
    text: 'x'
  }))
  const kept = peerAskSummaries(many, NOW)
  assert.equal(kept.length, 40)
  assert.equal(kept[0].id, 'a10')
  assert.equal(kept.at(-1).id, 'a49')
})
