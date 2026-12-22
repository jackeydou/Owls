import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { layoutSettingsSchema } = require('../../out/main/app/runtime.js')

test('the right sidebar list is kept, and older or unknown values show projects', () => {
  const saved = layoutSettingsSchema.parse({
    sidebarWidth: null,
    rightWidth: null,
    panelWidth: null,
    projectsOpen: true,
    rightPanel: 'cards'
  })
  assert.equal(saved.rightPanel, 'cards')
  const older = layoutSettingsSchema.parse({
    sidebarWidth: null,
    rightWidth: null,
    panelWidth: null,
    projectsOpen: false
  })
  assert.equal(older.rightPanel, 'projects')
  const unknown = layoutSettingsSchema.parse({ ...older, rightPanel: 'workers' })
  assert.equal(unknown.rightPanel, 'projects')
})

test('widths the user dragged to are kept', () => {
  const layout = layoutSettingsSchema.parse({
    sidebarWidth: 300,
    rightWidth: 352,
    panelWidth: null,
    projectsOpen: false
  })
  assert.equal(layout.sidebarWidth, 300)
  assert.equal(layout.rightWidth, 352)
  assert.equal(layout.panelWidth, null)
})

test('the right sidebar keeps one width; older per-tab widths are dropped', () => {
  const older = layoutSettingsSchema.parse({
    sidebarWidth: null,
    projectsWidth: 352,
    panelWidth: null,
    filesWidth: 640,
    browserWidth: 900,
    simulatorWidth: 420,
    projectsOpen: true,
    rightPanel: 'browser'
  })
  assert.equal(older.rightWidth, null)
  assert.equal('projectsWidth' in older, false)
  assert.equal('browserWidth' in older, false)
})

test('the old note panel width is dropped, since notes open in the right sidebar', () => {
  const older = layoutSettingsSchema.parse({
    sidebarWidth: null,
    rightWidth: null,
    panelWidth: null,
    cardWidth: 620,
    projectsOpen: false
  })
  assert.equal('cardWidth' in older, false)
})

test('the Notes layout defaults to cards and keeps a saved choice', () => {
  const older = layoutSettingsSchema.parse({
    sidebarWidth: null,
    rightWidth: null,
    panelWidth: null,
    projectsOpen: false
  })
  assert.equal(older.notesView, 'cards')
  assert.equal(layoutSettingsSchema.parse({ ...older, notesView: 'list' }).notesView, 'list')
  assert.equal(layoutSettingsSchema.parse({ ...older, notesView: 'board' }).notesView, 'cards')
})

test('channel groups default to none folded and keep what the user chose per device', () => {
  const older = layoutSettingsSchema.parse({
    sidebarWidth: null,
    rightWidth: null,
    panelWidth: null,
    projectsOpen: false
  })
  assert.deepEqual(older.channelGroups, {})
  const saved = layoutSettingsSchema.parse({
    ...older,
    channelGroups: { dv_0123abcd: true, dv_89abcdef: false }
  })
  assert.deepEqual(saved.channelGroups, { dv_0123abcd: true, dv_89abcdef: false })
  const broken = layoutSettingsSchema.parse({ ...older, channelGroups: { 'not a device': true } })
  assert.deepEqual(broken.channelGroups, {})
})
