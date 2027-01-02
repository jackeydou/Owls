import assert from 'node:assert/strict'
import test from 'node:test'
import {
  closeTabs,
  fitTabs,
  keysRightOf,
  moveTab,
  openTab,
  otherKeys,
  replaceTab
} from '../../src/renderer/src/router/right-tab-list.ts'

const tab = (key) => ({ key, kind: 'launcher' })
const row = (keys, active) => ({ tabs: keys.map(tab), active })
const keys = (state) => state.tabs.map((t) => t.key)

test('a new tab opens right after the shown one; an open one is only shown', () => {
  const state = row(['a', 'b', 'c'], 'a')
  const opened = openTab(state, tab('d'))
  assert.deepEqual(keys(opened), ['a', 'd', 'b', 'c'])
  assert.equal(opened.active, 'd')
  const again = openTab(opened, tab('c'))
  assert.deepEqual(keys(again), ['a', 'd', 'b', 'c'])
  assert.equal(again.active, 'c')
  // A tab opened without showing keeps the shown one, unless none shows.
  assert.equal(openTab(state, tab('e'), false).active, 'a')
  assert.equal(openTab(row([], null), tab('e'), false).active, 'e')
  assert.deepEqual(keys(openTab(row(['a'], null), tab('b'))), ['a', 'b'])
})

test('closing the shown tab shows its right neighbor, else its left one', () => {
  const state = row(['a', 'b', 'c'], 'b')
  assert.equal(closeTabs(state, new Set(['b'])).active, 'c')
  assert.equal(closeTabs(row(['a', 'b', 'c'], 'c'), new Set(['c'])).active, 'b')
  assert.equal(closeTabs(state, new Set(['b', 'c'])).active, 'a')
  assert.equal(closeTabs(state, new Set(['a'])).active, 'b')
  assert.deepEqual(closeTabs(state, new Set(['a', 'b', 'c'])), { tabs: [], active: null })
  assert.equal(closeTabs(state, new Set(['x'])), state)
  assert.deepEqual([...otherKeys(state, 'b')], ['a', 'c'])
  assert.deepEqual([...keysRightOf(state, 'a')], ['b', 'c'])
})

test('a tab replaced in place keeps its slot, and a copy elsewhere goes', () => {
  const state = row(['a', 'new', 'c'], 'new')
  const replaced = replaceTab(state, 'new', tab('list'))
  assert.deepEqual(keys(replaced), ['a', 'list', 'c'])
  assert.equal(replaced.active, 'list')
  const moved = replaceTab(row(['c', 'new'], 'new'), 'new', tab('c'))
  assert.deepEqual(keys(moved), ['c'])
  assert.equal(moved.active, 'c')
})

test('tabs move along the row', () => {
  const state = row(['a', 'b', 'c'], 'a')
  assert.deepEqual(keys(moveTab(state, 'a', 2)), ['b', 'c', 'a'])
  assert.deepEqual(keys(moveTab(state, 'c', 0)), ['c', 'a', 'b'])
  assert.equal(moveTab(state, 'b', 1), state)
})

test('a crowded row shrinks to icons, then leaves the rest to the menu', () => {
  assert.deepEqual(fitTabs(3, 0, 460), {
    titled: true,
    visible: { from: 0, to: 3 },
    menu: false
  })
  // Six tabs whose minimum widths fit, but not with the shown tab at its full title width.
  assert.equal(fitTabs(6, 5, 6 * 98 + 32).titled, false)
  assert.equal(fitTabs(6, 5, 5 * 98 + 222 + 32).titled, true)
  const icons = fitTabs(6, 2, 400)
  assert.equal(icons.titled, false)
  assert.equal(icons.menu, false)
  const crowded = fitTabs(20, 15, 360)
  assert.equal(crowded.menu, true)
  assert.ok(crowded.visible.from <= 15 && 15 < crowded.visible.to)
  assert.ok(crowded.visible.to - crowded.visible.from < 20)
})
