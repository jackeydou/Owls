import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { defaultDeviceIcon } = require('../../out/main/app/runtime.js')

test('this Mac defaults to a graphite desktop', () => {
  assert.deepEqual(defaultDeviceIcon('dv_00000001', 'mac', true), {
    glyph: 'desktop',
    color: 'graphite'
  })
})

test('other devices get a glyph by kind and a stable color that is not graphite', () => {
  assert.equal(defaultDeviceIcon('dv_00000002', 'mac', false).glyph, 'laptop')
  assert.equal(defaultDeviceIcon('dv_00000002', 'phone', false).glyph, 'phone')
  assert.equal(defaultDeviceIcon('dv_00000002', 'unknown', false).glyph, 'desktop')
  const colors = new Set()
  for (let i = 0; i < 40; i++) {
    const key = `dv_${String(i).padStart(8, '0')}`
    const icon = defaultDeviceIcon(key, 'mac', false)
    assert.deepEqual(defaultDeviceIcon(key, 'mac', false), icon)
    assert.notEqual(icon.color, 'graphite')
    colors.add(icon.color)
  }
  assert.ok(colors.size > 1)
})
