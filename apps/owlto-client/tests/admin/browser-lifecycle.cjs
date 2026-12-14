const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { app, BrowserWindow } = require('electron')
const { BrowserHost, BrowserManager, CdpGate } = require('../../out/main/app/runtime.js')

const root = mkdtempSync(join(tmpdir(), 'owlto-browser-test-'))
app.setPath('userData', root)
app.setPath('sessionData', root)

async function until(predicate, message) {
  const deadline = Date.now() + 5000
  while (!predicate()) {
    assert.ok(Date.now() < deadline, message)
    await delay(10)
  }
}

async function verifyBrowser() {
  const window = new BrowserWindow({ show: false })
  const shellViews = [...window.contentView.children]
  let snapshot = { activeId: null, tabs: [] }
  const owners = new Set(['a', 'b'])
  const tabs = new BrowserManager({
    home: () => join(root, 'browser'),
    downloadsRoot: () => join(root, 'downloads'),
    settings: () => ({ sites: [], askBeforeSubmit: true }),
    owner: (key) => (owners.has(key) ? { provider: 'codex', title: key } : null),
    changed: (next) => {
      snapshot = next
    },
    needs: () => {},
    idleMs: 100
  })
  const gate = new CdpGate(tabs)
  tabs.attachGate(gate)
  tabs.attachWindow(window)
  const host = new BrowserHost({
    entry: resolve(__dirname, '../../out/main/browser/host.js'),
    endpoint: (key) => gate.endpoint(key),
    waitForAgent: (key, timeout) => tabs.waitForAgent(key, timeout),
    beginRun: (key) => tabs.beginRun(key),
    shotsDir: () => join(root, 'screenshots'),
    handoff: (key, reason, timeout) => tabs.handoff(key, reason, timeout),
    takeDownloads: (key) => tabs.takeDownloads(key)
  })
  const run = async (key, code) => {
    const result = await host.run(key, code, 5000, 'restricted')
    assert.equal(result.ok, true, result.text)
    return JSON.parse(result.text.slice('Result: '.length))
  }
  try {
    const finishA = tabs.beginRun('a')
    const finishB = tabs.beginRun('b')
    await run('a', "await page.goto('data:text/html,<title>Page A</title>'); return null")
    await run('b', "await page.goto('data:text/html,<title>Page B</title>'); return null")
    const viewA = window.contentView.children.find(
      (view) => view.webContents?.getTitle() === 'Page A'
    )
    const viewB = window.contentView.children.find(
      (view) => view.webContents?.getTitle() === 'Page B'
    )
    assert.ok(viewA && viewB)
    const contentsA = viewA.webContents
    const contentsB = viewB.webContents

    assert.equal(await run('a', 'await page.close(); return page.isClosed()'), true)
    await until(() => snapshot.tabs.length === 1 && contentsA.isDestroyed(), 'Page A stayed open')
    assert.equal(snapshot.tabs[0].title, 'Page B')
    assert.equal(snapshot.activeId, snapshot.tabs[0].id)
    assert.ok(!window.contentView.children.includes(viewA))

    await run('b', 'await page.close({ runBeforeUnload: true }); return null')
    await until(() => snapshot.tabs.length === 0 && contentsB.isDestroyed(), 'Page B stayed open')
    assert.equal(snapshot.activeId, null)
    assert.deepEqual(window.contentView.children, shellViews, 'An empty Browser needs no page view')

    const user = tabs.newUserTab()
    await run('b', 'return null')
    const other = tabs.tabs('b')[0]
    const count = await run(
      'a',
      'await context.newPage(); await context.newPage(); return context.pages().length'
    )
    assert.equal(count, 3)
    const [held, ...idle] = tabs.tabs('a')
    const workers = window.contentView.children
      .map((view) => view.webContents)
      .filter((contents) => contents?.debugger.isAttached())
    await until(() => snapshot.tabs.length === 5, 'The panel did not see all five pages')
    tabs.takeOver(held.id)
    assert.equal(tabs.closeTab('a', held.id), false)
    finishA()
    await until(() => snapshot.tabs.length === 3, 'Worker A idle tabs were not reaped')
    assert.deepEqual(
      tabs.tabs('a').map((tab) => tab.id),
      [held.id]
    )
    assert.ok(idle.every((tab) => snapshot.tabs.every(({ id }) => tab.id !== id)))
    assert.equal(workers.filter((contents) => contents.isDestroyed()).length, 2)
    assert.deepEqual(
      snapshot.tabs.map(({ id }) => id),
      [user.id, other.id, held.id]
    )

    owners.delete('a')
    tabs.observe({ type: 'thread-removed', workerIds: ['a'] })
    await until(() => snapshot.tabs.at(-1)?.owner.kind === 'user', 'Held page was not retained')
    assert.deepEqual(tabs.tabs('a'), [])
    assert.equal(snapshot.tabs.at(-1).id, held.id)
    assert.equal(snapshot.tabs.at(-1).control.kind, 'user')
    assert.deepEqual(
      tabs.tabs('b').map((tab) => tab.id),
      [other.id]
    )
    finishB()
    await until(() => snapshot.tabs.length === 2, 'Worker B tabs were not reaped')
    const resumeB = tabs.beginRun('b')
    assert.equal(await run('b', 'return context.pages().length'), 1)
    assert.notEqual(tabs.tabs('b')[0].id, other.id)
    resumeB()
  } finally {
    host.close()
    tabs.close()
    gate.close()
    window.destroy()
  }
}

app.whenReady().then(async () => {
  let exit = 0
  try {
    await verifyBrowser()
    console.log('PASS: Playwright close, per-worker idle cleanup, and user tab ownership')
  } catch (error) {
    console.error(error)
    exit = 1
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
  app.exit(exit)
})
