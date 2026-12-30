import assert from 'node:assert/strict'
import test from 'node:test'
import { loadRuntime } from '../fixtures/helpers.mjs'

const { bundleIconFile, OPEN_IN_CATALOG, OpenInApps, settingsSchema } = loadRuntime()

/** A fake Mac: `files` are the app bundles on disk, `spotlight` maps bundle ids to paths. */
function fakeMac({ files = [], spotlight = {}, folders = ['/repo'], platform = 'darwin' } = {}) {
  const opened = []
  const os = {
    platform,
    home: '/Users/me',
    exists: async (path) => files.includes(path),
    spotlight: async (bundleId) => spotlight[bundleId] ?? [],
    icon: async (path) => `data:image/png;base64,${Buffer.from(path).toString('base64')}`,
    isFolder: async (path) => folders.includes(path),
    open: async (appPath, folder) => {
      opened.push([appPath, folder])
    }
  }
  return { os, opened }
}

test('only installed apps are listed, in catalog order, with their own icons', async () => {
  const { os } = fakeMac({
    files: [
      '/System/Library/CoreServices/Finder.app',
      '/Applications/Cursor.app',
      '/Users/me/Applications/Zed.app',
      '/System/Applications/Utilities/Terminal.app'
    ],
    spotlight: { 'com.jetbrains.goland': ['/Users/me/Applications/JetBrains Toolbox/GoLand.app'] }
  })
  const apps = await new OpenInApps(os).list()
  assert.deepEqual(
    apps.map((app) => app.id),
    ['cursor', 'zed', 'goland', 'finder', 'terminal']
  )
  assert.deepEqual(
    apps.map((app) => app.kind),
    ['editor', 'editor', 'editor', 'files', 'terminal']
  )
  assert.ok(apps.every((app) => app.icon?.startsWith('data:image/png;base64,')))
})

test('open-in filters platforms, launches bundles, validates inputs, and picks up late installs', async () => {
  assert.deepEqual(
    await new OpenInApps(
      fakeMac({ files: ['/Applications/Cursor.app'], platform: 'linux' }).os
    ).list(),
    []
  )
  const ghostty = fakeMac({ files: ['/Applications/Ghostty.app'] })
  await new OpenInApps(ghostty.os).open('ghostty', '/repo')
  assert.deepEqual(ghostty.opened, [['/Applications/Ghostty.app', '/repo']])

  const cursor = fakeMac({ files: ['/Applications/Cursor.app'] })
  const apps = new OpenInApps(cursor.os)
  await assert.rejects(apps.open('cursor', '/gone'), { code: 'request_unavailable' })
  await assert.rejects(apps.open('xcode', '/repo'), { code: 'request_unavailable' })
  assert.deepEqual(cursor.opened, [])

  const files = []
  const late = fakeMac({ files })
  const lateApps = new OpenInApps(late.os)
  assert.deepEqual(await lateApps.list(), [])
  files.push('/Applications/Visual Studio Code.app')
  await lateApps.open('vscode', '/repo')
  assert.deepEqual(late.opened, [['/Applications/Visual Studio Code.app', '/repo']])
})

test('catalog ids are unique, settings fall back on unknown apps, and Info.plist icons normalize', () => {
  const ids = OPEN_IN_CATALOG.map((entry) => entry.id)
  assert.equal(new Set(ids).size, ids.length)
  const field = settingsSchema.shape.openInApp
  assert.equal(field.parse(undefined), null)
  assert.equal(field.parse('notepad'), null)
  assert.equal(field.parse('zed'), 'zed')
  assert.equal(bundleIconFile({ CFBundleIconFile: 'Cursor.icns' }), 'Cursor.icns')
  assert.equal(bundleIconFile({ CFBundleIconFile: 'AppIcon' }), 'AppIcon.icns')
  for (const plist of [
    { CFBundleIconName: 'AppIcon' },
    { CFBundleIconFile: '../../etc/x' },
    { CFBundleIconFile: '' },
    null
  ])
    assert.equal(bundleIconFile(plist), null)
})
