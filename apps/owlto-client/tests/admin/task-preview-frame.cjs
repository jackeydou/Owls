// Runs in Electron (`pnpm test:desktop`): a task preview in the same sandboxed iframe, scheme
// privileges, protocol handler, and CSP the app uses must load its own linked files and run its
// scripts, and must not reach other workers' files, the network, the parent page, or Node.
const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { app, BrowserWindow, protocol } = require('electron')
const {
  PREVIEW_SCHEME,
  sandboxedNavigationAllowed,
  TaskArtifacts
} = require('../../out/main/app/runtime.js')

protocol.registerSchemesAsPrivileged([
  { scheme: PREVIEW_SCHEME, privileges: { standard: true, secure: true, corsEnabled: true } }
])

const PAGE = `<!doctype html>
<link rel="stylesheet" href="style.css">
<h1 id="title">Option A</h1>
<img id="own" src="assets/pic.svg">
<img id="other" src="owlto-preview://w_0000bbbb/pic.svg">
<img id="web" src="https://www.google.com/favicon.ico">
<script src="app.js"></script>
<script type="module" src="module.js"></script>
<script>
  window.inline = true
  fetch('app.js').then(() => { window.fetched = 'yes' }, () => { window.fetched = 'no' })
</script>`

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

app
  .whenReady()
  .then(async () => {
    const temp = realpathSync(mkdtempSync(join(tmpdir(), 'owlto-preview-frame-')))
    try {
      const artifacts = new TaskArtifacts(temp, join(temp, 'task-artifacts'))
      const folder = artifacts.ensure('w_0000aaaa')
      mkdirSync(join(folder, 'option-a', 'assets'), { recursive: true })
      writeFileSync(join(folder, 'option-a', 'index.html'), PAGE)
      writeFileSync(join(folder, 'option-a', 'style.css'), 'h1 { color: rgb(255, 0, 0) }')
      writeFileSync(
        join(folder, 'option-a', 'assets', 'pic.svg'),
        '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30"/></svg>'
      )
      writeFileSync(join(folder, 'option-a', 'app.js'), 'window.classic = true')
      writeFileSync(join(folder, 'option-a', 'module.js'), 'window.module = true')
      writeFileSync(join(artifacts.ensure('w_0000bbbb'), 'pic.svg'), '<svg/>')

      const served = []
      protocol.handle(PREVIEW_SCHEME, (request) => {
        served.push(new URL(request.url).pathname)
        // Both workers exist on disk; only the first is known, as for a removed thread.
        return artifacts.respond(request, (id) => id === 'w_0000aaaa')
      })
      const window = new BrowserWindow({
        show: false,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
      })
      const blocked = []
      window.webContents.on('will-frame-navigate', (event) => {
        if (event.isMainFrame) return
        const main = window.webContents.mainFrame
        const allowed = sandboxedNavigationAllowed({
          current: event.frame?.url ?? '',
          target: event.url,
          fromApp: event.initiator?.routingId === main.routingId
        })
        if (!allowed) {
          blocked.push(event.url)
          event.preventDefault()
        }
      })
      const url = artifacts.url('w_0000aaaa', join(folder, 'option-a', 'index.html'))
      await window.loadURL(
        `data:text/html,${encodeURIComponent(`<iframe sandbox="allow-scripts" src="${url}"></iframe>`)}`
      )
      await wait(1500)
      const frame = window.webContents.mainFrame.frames[0]
      assert.ok(frame, 'the preview frame loaded')
      const state = JSON.parse(
        await frame.executeJavaScript(`JSON.stringify({
          color: getComputedStyle(document.getElementById('title')).color,
          own: document.getElementById('own').naturalWidth,
          other: document.getElementById('other').naturalWidth,
          web: document.getElementById('web').naturalWidth,
          classic: window.classic === true,
          module: window.module === true,
          inline: window.inline === true,
          fetched: window.fetched,
          origin: location.origin,
          require: typeof require,
          owlto: typeof window.owlto,
          parent: (() => { try { return String(parent.document) } catch { return 'blocked' } })()
        })`)
      )
      assert.equal(state.color, 'rgb(255, 0, 0)', 'the linked stylesheet applies')
      assert.equal(state.own, 40, 'a linked image in a subfolder loads')
      assert.equal(state.classic, true, 'a linked script runs')
      assert.equal(state.module, true, 'a module script runs')
      assert.equal(state.inline, true, 'an inline script runs')
      assert.equal(state.other, 0, "another worker's file is blocked")
      assert.equal(state.web, 0, 'the network is blocked')
      assert.equal(state.fetched, 'no', 'fetch is blocked')
      assert.equal(state.origin, 'owlto-preview://w_0000aaaa')
      assert.equal(state.require, 'undefined', 'no Node')
      assert.equal(state.owlto, 'undefined', 'no app bridge')
      assert.equal(state.parent, 'blocked', 'no access to the app page')
      assert.ok(!served.includes('/pic.svg'), "the other worker's file was never requested")

      // The preview cannot navigate itself to the web.
      await frame.executeJavaScript(`location.href = 'https://example.com/'`).catch(() => {})
      await wait(500)
      assert.deepEqual(blocked, ['https://example.com/'])
      assert.equal(window.webContents.mainFrame.frames[0].url, url)
      console.log('task preview frame: ok')
      app.exit(0)
    } catch (error) {
      console.error(error)
      app.exit(1)
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
