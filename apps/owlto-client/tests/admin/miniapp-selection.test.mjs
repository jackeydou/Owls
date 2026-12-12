import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const {
  COPY_TIMEOUT_MS,
  MiniappSystem,
  miniappOpener,
  selectedTextIn
} = require('../../out/main/app/runtime.js')

/**
 * Stands in for `@owlto/mac-system`. `ax` is what Accessibility reports and `copied` what ⌘C
 * yields; `calls` records each call in order.
 */
function fakeNative({ trusted = true, ax = null, copied = null, front = 4242 } = {}) {
  const calls = []
  const native = {
    calls,
    ax,
    copied,
    frontmostApp: () =>
      front ? { pid: front, name: 'Chrome', bundleId: 'com.google.Chrome' } : null,
    accessibilityTrusted: () => trusted,
    selectedText: async (pid) => {
      calls.push(['ax', pid])
      return native.ax
    },
    copySelectedText: async (pid, timeoutMs) => {
      calls.push(['copy', pid, timeoutMs])
      if (native.copied instanceof Error) throw native.copied
      return native.copied
    },
    activate: () => true,
    pressPaste: () => true
  }
  return native
}

test('the selection comes from Accessibility first and ⌘C only when it reports none', async () => {
  const reported = fakeNative({ ax: 'From AX', copied: 'From copy' })
  assert.equal(await selectedTextIn(reported, 7), 'From AX')
  assert.deepEqual(reported.calls, [['ax', 7]])

  const silent = fakeNative({ ax: null, copied: 'From copy' })
  assert.equal(await selectedTextIn(silent, 7), 'From copy')
  assert.deepEqual(silent.calls, [
    ['ax', 7],
    ['copy', 7, COPY_TIMEOUT_MS]
  ])
  // Short enough not to hold up a hotkey, long enough for apps to answer ⌘C.
  assert.ok(COPY_TIMEOUT_MS >= 150 && COPY_TIMEOUT_MS <= 300)

  // ⌘C that leaves the clipboard alone resolves null: nothing is selected.
  assert.equal(await selectedTextIn(fakeNative({ ax: '', copied: null }), 7), null)
  const long = 'x'.repeat(100_001)
  assert.equal((await selectedTextIn(fakeNative({ copied: long }), 7)).length, 100_000)
})

test('the selection read before the panel shows answers when Accessibility cannot', async () => {
  const native = fakeNative({ ax: null, copied: 'Copied on open' })
  const system = new MiniappSystem(() => native)
  system.remember('coach')
  await system.readSelection('coach')
  assert.deepEqual(native.calls, [
    ['ax', 4242],
    ['copy', 4242, COPY_TIMEOUT_MS]
  ])
  native.calls.length = 0
  // Later calls never press ⌘C: the panel may have the keyboard by then.
  assert.equal(await system.selection('coach'), 'Copied on open')
  assert.deepEqual(native.calls, [['ax', 4242]])
  // A selection Accessibility reports live wins over the one copied on open.
  native.ax = 'Changed since'
  assert.equal(await system.selection('coach'), 'Changed since')
  // Opening again reads again; nothing selected then means nothing, not the last selection.
  native.ax = null
  native.copied = null
  system.remember('coach')
  await system.readSelection('coach')
  assert.equal(await system.selection('coach'), null)
})

test('reading on open does nothing without a source app or Accessibility, and never throws', async () => {
  const own = fakeNative({ front: process.pid, copied: 'x' })
  const fromOwlto = new MiniappSystem(() => own)
  fromOwlto.remember('coach')
  await fromOwlto.readSelection('coach')
  assert.deepEqual(own.calls, [])
  assert.equal(await fromOwlto.selection('coach'), null)

  const untrusted = fakeNative({ trusted: false, copied: 'x' })
  const locked = new MiniappSystem(() => untrusted)
  locked.remember('coach')
  await locked.readSelection('coach')
  assert.deepEqual(untrusted.calls, [])
  // The app's own call says why, so its window can offer System Settings.
  await assert.rejects(locked.selection('coach'), (error) => {
    assert.equal(error.access, 'accessibility')
    return true
  })

  const failing = fakeNative({ copied: new Error('pasteboard busy') })
  const flaky = new MiniappSystem(() => failing)
  flaky.remember('coach')
  const warn = console.warn
  console.warn = () => {}
  try {
    await flaky.readSelection('coach')
  } finally {
    console.warn = warn
  }
  assert.equal(await flaky.selection('coach'), null)

  const nowhere = new MiniappSystem(() => null)
  nowhere.remember('coach')
  await nowhere.readSelection('coach')
  assert.equal(nowhere.source('coach'), null)
})

test('the opener reads the selection before the panel shows, only for apps that declare it', async () => {
  const steps = []
  const system = {
    remember: (id) => steps.push(`remember ${id}`),
    readSelection: async (id) => {
      steps.push(`read ${id}`)
      await new Promise((resolve) => setTimeout(resolve, 5))
      steps.push(`read done ${id}`)
    },
    source: () => null
  }
  const opener = miniappOpener({
    miniapps: {
      list: () => [
        { id: 'coach', name: 'Coach' },
        { id: 'timer', name: 'Timer' }
      ],
      surface: () => ({ kind: 'panel', size: { width: 400, height: 300 } }),
      build: async (id) => {
        steps.push(`build ${id}`)
        return { ok: true }
      }
    },
    windows: { open: () => {} },
    panels: {
      has: () => false,
      isVisible: () => false,
      show: ({ id }) => steps.push(`show ${id}`)
    },
    system,
    readsSelection: (id) => id === 'coach'
  })
  assert.deepEqual(await opener.open('coach'), { opened: true })
  assert.deepEqual(steps, [
    'remember coach',
    'read coach',
    'build coach',
    'read done coach',
    'show coach'
  ])
  steps.length = 0
  await opener.open('timer')
  assert.deepEqual(steps, ['remember timer', 'build timer', 'show timer'])
})
