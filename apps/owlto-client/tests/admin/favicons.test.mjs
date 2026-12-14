import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const require = createRequire(import.meta.url)
const {
  FaviconService,
  faviconCandidates,
  faviconHost,
  iconContentType
} = require('../../out/main/app/runtime.js')

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const ICO = Buffer.from([0, 0, 1, 0, 1, 0, 16, 16])
const publicDns = async () => ['93.184.216.34']

function setup(t, routes, resolve = publicDns) {
  const dir = mkdtempSync(join(tmpdir(), 'owlto-favicons-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const requests = []
  let now = Date.parse('2026-12-12T00:00:00Z')
  const get = async (url, { maxBytes }) => {
    requests.push(url)
    const route = routes[url]
    if (!route)
      return {
        status: 404,
        location: null,
        contentType: 'text/html',
        body: Buffer.from('<h1>404</h1>'),
        truncated: false
      }
    if (route.redirect)
      return {
        status: 301,
        location: route.redirect,
        contentType: '',
        body: Buffer.alloc(0),
        truncated: false
      }
    const body = Buffer.isBuffer(route.body) ? route.body : Buffer.from(route.body)
    return {
      status: route.status ?? 200,
      location: null,
      contentType: route.type ?? '',
      body: body.subarray(0, maxBytes),
      truncated: body.length > maxBytes
    }
  }
  const service = new FaviconService({ dir, get, resolve, now: () => now })
  return {
    dir,
    requests,
    service,
    advance: (ms) => {
      now += ms
    },
    serve: (host) => service.serve(new Request(`owlto-favicon://${host}/`))
  }
}

test('faviconHost accepts public web links only', () => {
  assert.equal(faviconHost('https://GitHub.com/jackeydou/Owls/pull/327'), 'github.com')
  assert.equal(faviconHost('http://docs.example.org./a'), 'docs.example.org')
  assert.equal(faviconHost('https://localhost:3000/'), null)
  assert.equal(faviconHost('https://printer.local/'), null)
  assert.equal(faviconHost('https://192.168.1.2/'), null)
  assert.equal(faviconHost('https://[::1]/'), null)
  assert.equal(faviconHost('mailto:a@example.com'), null)
  assert.equal(faviconHost('not a url'), null)
})

test('faviconCandidates ranks declared icons and resolves them', () => {
  const html = `<html><head>
    <link rel="apple-touch-icon" href="/apple.png">
    <link rel="mask-icon" href="/mask.svg">
    <link rel="icon" type="image/png" sizes="16x16" href="/16.png">
    <link rel="icon" type="image/png" sizes="32x32" href="/32.png">
    <link rel="stylesheet" href="/site.css">
    <link href='http://cdn.example.com/icon.svg' rel='icon' type='image/svg+xml'>
  </head></html>`
  assert.deepEqual(faviconCandidates(html, 'https://example.com/docs/'), [
    'https://cdn.example.com/icon.svg',
    'https://example.com/32.png',
    'https://example.com/16.png',
    'https://example.com/apple.png'
  ])
  assert.deepEqual(
    faviconCandidates(
      '<base href="/static/"><link rel="shortcut icon" href="fav.ico">',
      'https://a.com/x'
    ),
    ['https://a.com/static/fav.ico']
  )
  assert.deepEqual(
    faviconCandidates('<link rel="icon" href="data:image/png;base64,AA">', 'https://a.com/'),
    []
  )
})

test('iconContentType rejects error pages and sniffs untyped icons', () => {
  assert.equal(iconContentType('image/png', 'https://a.com/i.png', PNG), 'image/png')
  assert.equal(
    iconContentType('application/octet-stream', 'https://a.com/favicon.ico', ICO),
    'image/x-icon'
  )
  assert.equal(iconContentType('text/plain', 'https://a.com/i', PNG), 'image/png')
  assert.equal(
    iconContentType('text/xml', 'https://a.com/i', Buffer.from('<?xml version="1.0"?><svg/>')),
    'image/svg+xml'
  )
  assert.equal(
    iconContentType('image/png', 'https://a.com/i.png', Buffer.from('<!doctype html>')),
    null
  )
  assert.equal(iconContentType('image/png', 'https://a.com/i.png', Buffer.alloc(0)), null)
})

test('serves the icon a page declares and caches it per host', async (t) => {
  const app = setup(t, {
    'https://example.com/': { type: 'text/html', body: '<link rel="icon" href="/icon.png">' },
    'https://example.com/icon.png': { type: 'image/png', body: PNG }
  })
  const response = await app.serve('example.com')
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG)
  const again = await app.serve('example.com')
  assert.equal(again.status, 200)
  assert.deepEqual(app.requests, ['https://example.com/', 'https://example.com/icon.png'])
})

test('falls back to /favicon.ico, and caches a miss for a day', async (t) => {
  const app = setup(t, {
    'https://example.com/': { type: 'text/html', body: '<title>No icons</title>' },
    'https://example.com/favicon.ico': { type: 'image/x-icon', body: ICO }
  })
  assert.equal((await app.serve('example.com')).headers.get('content-type'), 'image/x-icon')

  const empty = setup(t, { 'https://none.example/': { type: 'text/html', body: '<p>hi</p>' } })
  assert.equal((await empty.serve('none.example')).status, 404)
  assert.equal((await empty.serve('none.example')).status, 404)
  assert.equal(empty.requests.length, 2)
  empty.advance(25 * 60 * 60 * 1000)
  await empty.serve('none.example')
  assert.equal(empty.requests.length, 4)
})

test('shares one fetch between concurrent requests for a host', async (t) => {
  const app = setup(t, {
    'https://example.com/': { type: 'text/html', body: '<link rel="icon" href="/i.png">' },
    'https://example.com/i.png': { type: 'image/png', body: PNG }
  })
  const results = await Promise.all([app.serve('example.com'), app.serve('example.com')])
  assert.deepEqual(
    results.map((r) => r.status),
    [200, 200]
  )
  assert.equal(app.requests.length, 2)
})

test('follows redirects only to public hosts and skips oversized icons', async (t) => {
  const resolve = async (host) => (host === 'evil.example' ? ['127.0.0.1'] : ['93.184.216.34'])
  const app = setup(
    t,
    {
      'https://example.com/': {
        type: 'text/html',
        body: '<link rel="icon" href="/big.png"><link rel="icon" sizes="16x16" href="/r.png">'
      },
      'https://example.com/big.png': { type: 'image/png', body: Buffer.alloc(300 * 1024, 1) },
      'https://example.com/r.png': { redirect: 'https://evil.example/i.png' },
      'https://evil.example/i.png': { type: 'image/png', body: PNG }
    },
    resolve
  )
  assert.equal((await app.serve('example.com')).status, 404)
  assert.ok(!app.requests.includes('https://evil.example/i.png'))
})

test('refuses local hosts without fetching', async (t) => {
  const app = setup(t, {})
  assert.equal((await app.serve('localhost')).status, 404)
  assert.equal((await app.serve('192.168.1.1')).status, 404)
  assert.equal(app.requests.length, 0)
  assert.equal(existsSync(join(app.dir, 'localhost.json')), false)
})
