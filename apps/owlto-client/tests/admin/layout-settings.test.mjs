import assert from 'node:assert/strict'
import test from 'node:test'
import { loadRuntime } from '../fixtures/helpers.mjs'

const { layoutSettingsSchema } = loadRuntime()
const base = { sidebarWidth: null, rightWidth: null, panelWidth: null, projectsOpen: false }

test('right sidebar tabs persist valid entries and reset legacy or invalid values', () => {
  const rightTabs = {
    tabs: [
      { kind: 'list', panel: 'cards' },
      { kind: 'worker', workerId: 'w-1', device: null },
      { kind: 'worker', workerId: 'w-2', device: 'dv_0123abcd' },
      { kind: 'file', target: { ref: 'src/a.ts', base: { kind: 'none' } }, device: null }
    ],
    active: 1
  }
  assert.deepEqual(
    layoutSettingsSchema.parse({ ...base, projectsOpen: true, rightTabs }).rightTabs,
    rightTabs
  )
  const older = layoutSettingsSchema.parse({ ...base, rightPanel: 'cards' })
  assert.deepEqual(older.rightTabs, { tabs: [], active: null })
  assert.equal('rightPanel' in older, false)
  const broken = layoutSettingsSchema.parse({
    ...base,
    rightTabs: { tabs: [{ kind: 'list', panel: 'workers' }], active: 0 }
  })
  assert.deepEqual(broken.rightTabs, { tabs: [], active: null })
})

test('pane widths persist while legacy per-tab and note-panel widths are dropped', () => {
  const layout = layoutSettingsSchema.parse({ ...base, sidebarWidth: 300, rightWidth: 352 })
  assert.equal(layout.sidebarWidth, 300)
  assert.equal(layout.rightWidth, 352)
  assert.equal(layout.panelWidth, null)

  const legacy = layoutSettingsSchema.parse({
    ...base,
    projectsWidth: 352,
    filesWidth: 640,
    browserWidth: 900,
    simulatorWidth: 420,
    cardWidth: 620,
    projectsOpen: true,
    rightPanel: 'browser'
  })
  assert.equal(legacy.rightWidth, null)
  for (const dropped of ['projectsWidth', 'browserWidth', 'cardWidth'])
    assert.equal(dropped in legacy, false)
})

test('notes layout and channel group folds use safe defaults and drop invalid values', () => {
  const defaults = layoutSettingsSchema.parse(base)
  assert.equal(defaults.notesView, 'cards')
  assert.equal(layoutSettingsSchema.parse({ ...base, notesView: 'list' }).notesView, 'list')
  assert.equal(layoutSettingsSchema.parse({ ...base, notesView: 'board' }).notesView, 'cards')

  assert.equal(defaults.mapInput, 'trackpad')
  assert.equal(layoutSettingsSchema.parse({ ...base, mapInput: 'mouse' }).mapInput, 'mouse')
  assert.equal(layoutSettingsSchema.parse({ ...base, mapInput: 'pen' }).mapInput, 'trackpad')

  assert.deepEqual(defaults.channelGroups, {})
  const groups = { dv_0123abcd: true, dv_89abcdef: false }
  assert.deepEqual(
    layoutSettingsSchema.parse({ ...base, channelGroups: groups }).channelGroups,
    groups
  )
  assert.deepEqual(
    layoutSettingsSchema.parse({ ...base, channelGroups: { 'not a device': true } }).channelGroups,
    {}
  )
})
