const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { app, BrowserWindow } = require('electron')
const {
  BrowserHost,
  BrowserManager,
  CdpGate,
  utilityBrowserHost
} = require('../../out/main/app/runtime.js')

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

/** A dropped gate connection: the call it breaks fails once, and the queued call reconnects. */
async function verifyReconnect(host, gate, run) {
  const clients = () => [...gate.clients].filter((client) => client.key === 'c')
  await run('c', "await page.goto('data:text/html,<title>Page C</title>'); return null")
  assert.equal(clients().length, 1)
  const broken = host.run(
    'c',
    'await new Promise((done) => setTimeout(done, 400)); return await page.title()',
    5000,
    'restricted'
  )
  const queued = host.run(
    'c',
    'return await page.evaluate(() => { window.runs = (window.runs ?? 0) + 1; return window.runs })',
    5000,
    'restricted'
  )
  await delay(150)
  for (const client of clients()) client.socket.terminate()
  assert.equal((await broken).ok, false, 'the call on the dropped connection fails')
  const result = await queued
  assert.equal(result.ok, true, result.text)
  assert.equal(JSON.parse(result.text.slice('Result: '.length)), 1, 'the queued script ran once')
  await until(() => clients().length === 1, 'the worker did not end with one connection')
  assert.equal(await run('c', 'return await page.evaluate(() => window.runs)'), 1)
}

/** Pages the user holds stay theirs: closes, pop-ups, and idle cleanup leave them alone. */
async function verifyUserControl({ window, tabs, host, run, snapshot }) {
  const [held] = tabs.tabs('c')
  const contents = window.contentView.children
    .map((view) => view.webContents)
    .find((candidate) => candidate?.getTitle() === 'Page C')
  assert.ok(held && contents)

  // Taking over mid-script: the gate refuses the close. Playwright waits for a close that
  // never comes, so the call ends at its timeout, and the user's page stays open.
  const close = host.run(
    'c',
    "await new Promise((done) => setTimeout(done, 400)); await page.close(); return 'closed'",
    1500,
    'restricted'
  )
  await delay(150)
  tabs.takeOver(held.id)
  const closed = await close
  assert.equal(closed.ok, false, closed.text)
  assert.ok(!contents.isDestroyed(), 'a held page stays open')
  assert.deepEqual(
    tabs.tabs('c').map((tab) => tab.id),
    [held.id]
  )

  const before = snapshot().tabs.length
  await contents.executeJavaScript("window.open('data:text/html,<title>Popup</title>')", true)
  await until(() => snapshot().tabs.length === before + 1, 'the pop-up did not open')
  assert.equal(snapshot().tabs.at(-1).owner.kind, 'user', 'a pop-up the user opened is theirs')
  assert.equal(tabs.tabs('c').length, 1)

  // No call is running, so only the user's hold keeps the page past the idle limit.
  tabs.closeTabById(snapshot().tabs.at(-1).id)
  await delay(300)
  assert.ok(!contents.isDestroyed(), 'idle cleanup skipped the held page')
  tabs.handBack(held.id)
  assert.ok(!contents.isDestroyed(), 'handing back restarts the idle wait')
  // Idle cleanup dropped the worker's connection; a new one picks the held page up again.
  const resume = tabs.beginRun('c')
  assert.equal(await run('c', 'return await page.evaluate(() => window.runs)'), 1)
  resume()
  await until(() => contents.isDestroyed(), 'the handed-back page was not reaped')

  await run('c', "await page.goto('data:text/html,<title>Sign in</title>'); return null")
  const [signIn] = tabs.tabs('c')
  const handoff = host.handoff('c', 'Sign in', 5000)
  await delay(300)
  assert.deepEqual(
    tabs.tabs('c').map((tab) => tab.id),
    [signIn.id],
    'a waiting hand-off keeps its page'
  )
  tabs.handBack(signIn.id)
  assert.equal((await handoff).ok, true)
  await until(() => tabs.tabs('c').length === 0, 'the page was not reaped after the hand-off')
}

async function verifyBrowser() {
  const window = new BrowserWindow({ show: false })
  const shellViews = [...window.contentView.children]
  let snapshot = { activeId: null, tabs: [] }
  const owners = new Set(['a', 'b', 'c'])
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
    fork: () => utilityBrowserHost(resolve(__dirname, '../../out/main/browser/host.js')),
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

    await verifyReconnect(host, gate, run)
    await verifyUserControl({ window, tabs, host, run, snapshot: () => snapshot })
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
