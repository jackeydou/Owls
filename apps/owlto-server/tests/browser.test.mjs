import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  BrowserHost,
  CdpGate,
  childBrowserHost,
  defaultBrowserSettings,
  findChromium,
  HeadlessBrowser
} from '../dist/testing.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const HOST_ENTRY = resolve(here, '../dist/browser-host.mjs')
const chromium = findChromium(null)

/** A site that signs in with a cookie and serves one download. */
async function site(t) {
  const server = createServer((req, res) => {
    const who = /who=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
    if (req.url.startsWith('/login')) {
      res.writeHead(302, { 'Set-Cookie': 'who=owl; Max-Age=3600; Path=/', Location: '/' })
      return res.end()
    }
    if (req.url === '/file') {
      res.writeHead(200, { 'Content-Disposition': 'attachment; filename="report.txt"' })
      return res.end('hello')
    }
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end(`<title>${who ? `Hi ${who}` : 'Sign in'}</title><a id=dl href=/file>file</a>`)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return `http://127.0.0.1:${server.address().port}`
}

function start(root) {
  const frames = []
  const tabs = new HeadlessBrowser({
    executable: () => chromium,
    home: join(root, 'browser'),
    downloadsRoot: () => join(root, 'downloads'),
    owner: () => ({ provider: 'claude', title: 'Test worker' }),
    changed: () => {},
    settings: () => defaultBrowserSettings,
    needs: () => {},
    frame: (frame) => frames.push(frame)
  })
  const gate = new CdpGate(tabs)
  tabs.attachGate(gate)
  const runner = new BrowserHost({
    fork: () => childBrowserHost(HOST_ENTRY),
    endpoint: async (key) => {
      await tabs.ensure()
      return gate.endpoint(key)
    },
    waitForAgent: (key, ms) => tabs.waitForAgent(key, ms),
    beginRun: (key) => tabs.beginRun(key),
    shotsDir: () => join(root, 'shots'),
    handoff: (key, reason, ms) => tabs.handoff(key, reason, ms),
    takeDownloads: (key) => tabs.takeDownloads(key)
  })
  const run = async (key, code) => {
    const result = await runner.run(key, code, 20_000, 'restricted')
    assert.equal(result.ok, true, result.text)
    return result.text
  }
  return {
    tabs,
    frames,
    run,
    close() {
      runner.close()
      gate.close()
      return tabs.close()
    }
  }
}

test('workers drive headless Chromium, the user takes over, and sign-ins survive a restart', {
  skip: chromium ? false : 'no Chromium on this machine',
  timeout: 90_000
}, async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'owlto-browser-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const url = await site(t)

  const first = start(root)
  try {
    await first.run('w1', `await page.goto('${url}/login'); return await page.title()`)
    assert.match(await first.run('w1', 'return await page.title()'), /Hi owl/)
    const [tab] = first.tabs.snapshot().tabs
    assert.equal(tab.owner.kind, 'worker')
    assert.equal(tab.title, 'Hi owl')

    // Workers never see the user's own tabs.
    const mine = await first.tabs.newUserTab()
    assert.match(await first.run('w1', 'return context.pages().length'), /1/)
    await first.tabs.closeTabById(mine.id)

    // The streamed panel gets frames at the size it asks for.
    await first.tabs.watch({ tabId: tab.id, width: 400, height: 500 })
    const deadline = Date.now() + 10_000
    while (!first.frames.some((f) => f.width === 400 && f.height === 500)) {
      assert.ok(
        Date.now() < deadline,
        `no frame at the watched size: ${JSON.stringify(first.frames.slice(-3).map((f) => [f.width, f.height]))}`
      )
      await new Promise((done) => setTimeout(done, 100))
    }
    await first.tabs.watch(null)

    // While the user holds the tab, a script waits; input reaches only a held tab.
    first.tabs.takeOver(tab.id)
    const held = await first.tabs.waitForAgent('w1', 200)
    assert.equal(held, false)
    first.tabs.handBack(tab.id)

    // Downloads land in the worker's folder, and the script's result names them.
    const text = await first.run(
      'w1',
      "await page.click('#dl'); await page.waitForTimeout(1500); return 'clicked'"
    )
    assert.match(text, /Downloaded:[\s\S]*w1[/\\]report\.txt/)
  } finally {
    await first.close()
  }
  const files = readdirSync(join(root, 'downloads'), { recursive: true }).map(String)
  assert.ok(
    files.some((f) => f.endsWith('report.txt')),
    `downloads: ${files.join(', ')}`
  )

  const second = start(root)
  try {
    assert.match(
      await second.run('w2', `await page.goto('${url}/'); return await page.title()`),
      /Hi owl/
    )
  } finally {
    await second.close()
  }
})
