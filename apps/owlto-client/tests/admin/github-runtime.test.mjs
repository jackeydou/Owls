import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { cipher, memoryRouterStore, staleSecret } from '../fixtures/router-store.mjs'

const require = createRequire(import.meta.url)
const { GitHubAuth, parseGitHubRemote } = require('../../out/main/app/runtime.js')

const json = (body, init) =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' }, ...init })
/** Answers each request from a route table of URL suffixes, in order, and records the calls. */
function fakeHttp(routes) {
  const calls = []
  const http = async (url, init = {}) => {
    calls.push({ url, body: init.body?.toString() ?? '' })
    const route = Object.keys(routes).find((suffix) => url.endsWith(suffix))
    assert.ok(route, `unexpected request to ${url}`)
    const reply = routes[route].length > 1 ? routes[route].shift() : routes[route][0]
    return reply instanceof Error ? Promise.reject(reply) : json(...reply)
  }
  return { http, calls }
}
const deviceCode = {
  device_code: 'device',
  user_code: 'ABCD-1234',
  verification_uri: 'https://github.com/login/device',
  expires_in: 900,
  interval: 0
}
const granted = { access_token: 'first', refresh_token: 'r1', expires_in: 28800 }
const signedIn = (events) =>
  new Promise((resolve) => {
    const check = setInterval(() => {
      if (events.at(-1)?.status === 'pending') return
      clearInterval(check)
      resolve(events.at(-1))
    }, 1)
  })
async function signInAuth(reply = granted, extra = {}) {
  const store = memoryRouterStore()
  const routes = {
    'device/code': [[deviceCode]],
    'oauth/access_token': [[reply], ...(extra.tokens ?? [])],
    '/user': [[{ login: 'owl' }]]
  }
  const { http, calls } = fakeHttp(routes)
  const events = []
  const auth = new GitHubAuth(store, cipher, (account) => events.push(account), http)
  await auth.signIn()
  await signedIn(events)
  return { auth, calls, events, store }
}

test('device flow waits for the user, honors slow_down, and stores the session encrypted', async () => {
  const store = memoryRouterStore()
  const { http, calls } = fakeHttp({
    'device/code': [[deviceCode]],
    'oauth/access_token': [
      [{ error: 'authorization_pending' }],
      [{ error: 'slow_down', interval: 0 }],
      [granted]
    ],
    '/user': [[{ login: 'owl' }]]
  })
  const events = []
  const auth = new GitHubAuth(store, cipher, (account) => events.push(account), http)
  const pending = await auth.signIn()
  assert.equal(pending.status, 'pending')
  assert.equal(pending.userCode, 'ABCD-1234')
  assert.deepEqual(await signedIn(events), {
    status: 'signed-in',
    login: 'owl',
    method: 'app',
    failure: null
  })
  assert.equal(calls.filter((c) => c.url.endsWith('oauth/access_token')).length, 3)
  assert.doesNotMatch(store.credential('github').secret, /first/)
  assert.equal(await auth.token(), 'first')
})

test('a declined device flow reports why, and cancel stops polling', async () => {
  const declined = fakeHttp({
    'device/code': [[deviceCode]],
    'oauth/access_token': [[{ error: 'access_denied' }]]
  })
  const events = []
  const auth = new GitHubAuth(memoryRouterStore(), cipher, (a) => events.push(a), declined.http)
  await auth.signIn()
  assert.deepEqual(await signedIn(events), { status: 'signed-out', failure: 'denied' })

  const waiting = fakeHttp({
    'device/code': [[{ ...deviceCode, interval: 60 }]],
    'oauth/access_token': [[{ error: 'authorization_pending' }]]
  })
  const cancelled = []
  const other = new GitHubAuth(memoryRouterStore(), cipher, (a) => cancelled.push(a), waiting.http)
  await other.signIn()
  other.cancelSignIn()
  assert.deepEqual(other.account(), { status: 'signed-out', failure: null })
  assert.equal(waiting.calls.filter((c) => c.url.endsWith('oauth/access_token')).length, 0)
})

test('an expired token refreshes once, even for concurrent callers, and rotates', async () => {
  const { auth, calls } = await signInAuth(
    { access_token: 'stale', refresh_token: 'r1', expires_in: 0 },
    { tokens: [[{ access_token: 'fresh', refresh_token: 'r2', expires_in: 28800 }]] }
  )
  assert.deepEqual(await Promise.all([auth.token(), auth.token()]), ['fresh', 'fresh'])
  const refreshes = calls.filter((c) => c.body.includes('grant_type=refresh_token'))
  assert.equal(refreshes.length, 1)
  assert.match(refreshes[0].body, /refresh_token=r1/)
  assert.equal(await auth.token(), 'fresh')
})

test('a rejected refresh token signs the user out, but a dropped request does not', async () => {
  const offline = await signInAuth(
    { access_token: 'stale', refresh_token: 'r1', expires_in: 0 },
    { tokens: [new Error('offline')] }
  )
  await assert.rejects(offline.auth.token())
  assert.equal(offline.auth.account().status, 'signed-in')

  const rejected = await signInAuth(
    { access_token: 'stale', refresh_token: 'r1', expires_in: 0 },
    { tokens: [[{ error: 'bad_refresh_token' }]] }
  )
  assert.equal(await rejected.auth.token(), null)
  assert.deepEqual(rejected.auth.account(), { status: 'signed-out', failure: 'expired' })
})

test('the gh CLI connection reads its token per request and never stores it', async () => {
  const store = memoryRouterStore()
  const { http } = fakeHttp({ '/user': [[{ login: 'owl' }]] })
  let reads = 0
  const ghToken = async () => `gho_${++reads}`
  const auth = new GitHubAuth(store, cipher, () => {}, http, ghToken)
  assert.deepEqual(await auth.connectGhCli(), {
    status: 'signed-in',
    login: 'owl',
    method: 'gh-cli',
    failure: null
  })
  assert.doesNotMatch((await cipher.decrypt(store.credential('github').secret)).plain, /gho_/)
  assert.equal(await auth.token(), 'gho_2')
  assert.equal(await auth.token(), 'gho_3')
})

test('a missing gh sign-in is reported without storing a connection', async () => {
  const store = memoryRouterStore()
  const { http } = fakeHttp({})
  const auth = new GitHubAuth(
    store,
    cipher,
    () => {},
    http,
    async () => null
  )
  assert.deepEqual(await auth.connectGhCli(), { status: 'signed-out', failure: 'gh-unavailable' })
  assert.equal(store.credential('github'), null)
})

test('a personal access token is checked first, then stored encrypted', async () => {
  const store = memoryRouterStore()
  const { http } = fakeHttp({ '/user': [[{}, { status: 401 }], [{ login: 'owl' }]] })
  const auth = new GitHubAuth(store, cipher, () => {}, http)
  assert.deepEqual(await auth.connectToken('bad'), {
    status: 'signed-out',
    failure: 'invalid-token'
  })
  assert.equal(store.credential('github'), null)
  assert.equal((await auth.connectToken('good')).method, 'token')
  assert.equal(auth.method(), 'token')
  assert.doesNotMatch(store.credential('github').secret, /good/)
  assert.equal(await auth.token(), 'good')
  auth.signOut()
  assert.equal(store.credential('github'), null)
})

test('connecting another way replaces the current connection', async () => {
  const store = memoryRouterStore()
  const { http } = fakeHttp({ '/user': [[{ login: 'owl' }]] })
  const other = new GitHubAuth(
    store,
    cipher,
    () => {},
    http,
    async () => 'gho'
  )
  await other.connectToken('pat')
  await other.connectGhCli()
  assert.equal(other.method(), 'gh-cli')
  assert.equal(await other.token(), 'gho')
  const failed = new GitHubAuth(
    store,
    cipher,
    () => {},
    http,
    async () => null
  )
  await failed.load()
  const kept = await failed.connectGhCli()
  assert.equal(kept.status, 'signed-in')
  assert.equal(kept.failure, 'gh-unavailable')
})

test('a stored connection loads after a restart, and old encryption is replaced', async () => {
  const store = memoryRouterStore()
  const { http } = fakeHttp({ '/user': [[{ login: 'owl' }]] })
  await new GitHubAuth(store, cipher, () => {}, http).connectToken('pat')
  const events = []
  const restarted = new GitHubAuth(store, cipher, (account) => events.push(account), http)
  assert.equal(restarted.account().status, 'signed-out', 'nothing is decrypted before load')
  await restarted.load()
  assert.deepEqual(events, [{ status: 'signed-in', login: 'owl', method: 'token', failure: null }])
  assert.equal(await restarted.token(), 'pat')

  const session = { accessToken: 'old', refreshToken: null, expiresAt: null, login: 'owl' }
  store.saveCredential('github', 'github_app_user', staleSecret(JSON.stringify(session)))
  const legacy = new GitHubAuth(store, cipher, () => {}, http)
  assert.equal(await legacy.token(), 'old', 'token() waits for the stored connection')
  assert.equal(legacy.method(), 'app')
  assert.equal((await cipher.decrypt(store.credential('github').secret)).stale, false)

  store.saveCredential('github', 'github_token', 'not-a-secret')
  const unreadable = new GitHubAuth(store, cipher, () => {}, http)
  await unreadable.load()
  assert.deepEqual(unreadable.account(), { status: 'signed-out', failure: null })
  assert.equal(await unreadable.token(), null)
})

test('a sign-in without secure storage is refused', async () => {
  const locked = { ...cipher, unavailable: async () => 'No keychain.' }
  const auth = new GitHubAuth(memoryRouterStore(), locked, () => {}, fakeHttp({}).http)
  await assert.rejects(auth.connectToken('pat'), (e) => e.code === 'secure_storage_unavailable')
})

test('parseGitHubRemote reads github.com remotes and nothing else', () => {
  const repository = { owner: 'jackeydou', name: 'Owls' }
  assert.deepEqual(parseGitHubRemote('git@github.com:jackeydou/Owls.git'), repository)
  assert.deepEqual(parseGitHubRemote('https://github.com/jackeydou/Owls'), repository)
  assert.deepEqual(parseGitHubRemote('https://x:y@github.com/jackeydou/Owls.git'), repository)
  assert.deepEqual(parseGitHubRemote('ssh://git@github.com/jackeydou/Owls.git'), repository)
  assert.equal(parseGitHubRemote('git@gitlab.com:jackeydou/Owls.git'), null)
  assert.equal(parseGitHubRemote('https://github.com.evil.test/jackeydou/Owls'), null)
})
