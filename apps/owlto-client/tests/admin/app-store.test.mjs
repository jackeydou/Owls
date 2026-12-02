import assert from 'node:assert/strict'
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto'
import { createRequire } from 'node:module'
import test from 'node:test'
import { cipher } from '../fixtures/router-store.mjs'

const require = createRequire(import.meta.url)
const {
  AppStoreService,
  AscClient,
  ascAccountId,
  ascToken,
  buildBeta,
  versionState
} = require('../../out/main/app/runtime.js')

const { privateKey: keyObject } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const privateKey = keyObject.export({ type: 'pkcs8', format: 'pem' }).toString()
const credentials = {
  issuerId: '69a6de70-0000-47e3-e053-5b8c7c11a4d1',
  keyId: 'ABC123DEFG',
  privateKey
}

const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString())
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Answers each request by method and path, and records every call. */
function fakeHttp(routes) {
  const calls = []
  const http = async (url, init = {}) => {
    const { pathname } = new URL(url)
    const method = init.method ?? 'GET'
    calls.push({ method, url, body: init.body ? JSON.parse(init.body) : null })
    const route = routes[`${method} ${pathname}`]
    assert.ok(route, `unexpected request ${method} ${pathname}`)
    return typeof route === 'function' ? route(url) : json(route)
  }
  return { http, calls }
}

function memoryAccounts() {
  const rows = new Map()
  return {
    all: () => [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)),
    get: (id) => rows.get(id) ?? null,
    save: (row) => rows.set(row.id, { ...row }),
    remove: (id) => rows.delete(id)
  }
}

const groups = {
  data: [
    { type: 'betaGroups', id: 'g-ext', attributes: { name: 'Friends', isInternalGroup: false } },
    { type: 'betaGroups', id: 'g-int', attributes: { name: 'Team', isInternalGroup: true } }
  ]
}
const testers = { data: [], meta: { paging: { total: 3 } } }

test('ascToken signs an ES256 token App Store Connect accepts', () => {
  const token = ascToken(credentials, 1_000)
  const [header, payload, signature] = token.split('.')
  assert.deepEqual(decode(header), { alg: 'ES256', kid: 'ABC123DEFG', typ: 'JWT' })
  assert.deepEqual(decode(payload), {
    iss: credentials.issuerId,
    iat: 1_000,
    exp: 1_000 + 15 * 60,
    aud: 'appstoreconnect-v1'
  })
  const valid = verify(
    'sha256',
    Buffer.from(`${header}.${payload}`),
    { key: createPublicKey(keyObject), dsaEncoding: 'ieee-p1363' },
    Buffer.from(signature, 'base64url')
  )
  assert.equal(valid, true)
})

test('ascToken refuses a key that is not a P-256 key', () => {
  const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 })
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString()
  assert.throws(() => ascToken({ ...credentials, privateKey: rsa }, 0))
})

test('ascAccountId is the same for the same key on any Mac', () => {
  const id = ascAccountId(credentials.issuerId, credentials.keyId)
  assert.match(id, /^[a-f0-9]{16}$/)
  assert.equal(ascAccountId(credentials.issuerId.toUpperCase(), credentials.keyId), id)
  assert.notEqual(ascAccountId(credentials.issuerId, 'OTHER12345'), id)
})

test('AscClient maps Apple errors to failure codes without the token', async () => {
  const cases = [
    [401, 'asc_auth_failed'],
    [403, 'asc_forbidden'],
    [429, 'asc_rate_limited'],
    [409, 'asc_request_failed']
  ]
  for (const [status, code] of cases) {
    const client = new AscClient(credentials, async () =>
      json({ errors: [{ title: 'Nope', detail: `Apple said ${status}` }] }, status)
    )
    await assert.rejects(client.get('/v1/apps'), (error) => {
      assert.equal(error.code, code)
      assert.equal(error.message, `Apple said ${status}`)
      return true
    })
  }
  const offline = new AscClient(credentials, async () => {
    throw new TypeError('fetch failed')
  })
  await assert.rejects(offline.get('/v1/apps'), { code: 'asc_unavailable' })
})

test('AscClient reuses its token until it nears expiry', async () => {
  const seen = []
  let now = 0
  const client = new AscClient(
    credentials,
    async (_url, init) => {
      seen.push(init.headers.authorization)
      return json({ data: [] })
    },
    () => now
  )
  await client.get('/v1/apps')
  now = 60
  await client.get('/v1/apps')
  now = 15 * 60
  await client.get('/v1/apps')
  assert.equal(seen[0], seen[1])
  assert.notEqual(seen[1], seen[2])
})

test('build and version states map to the panel states', () => {
  assert.equal(buildBeta('IN_BETA_TESTING'), 'ready')
  assert.equal(buildBeta('MISSING_EXPORT_COMPLIANCE'), 'missing_compliance')
  assert.equal(buildBeta('WAITING_FOR_BETA_REVIEW'), 'in_beta_review')
  assert.equal(buildBeta('SOMETHING_NEW'), 'other')
  assert.equal(versionState('PREPARE_FOR_SUBMISSION'), 'preparing')
  assert.equal(versionState('READY_FOR_DISTRIBUTION'), 'live')
  assert.equal(versionState('SOMETHING_NEW'), 'other')
})

function service(routes, link = { enabled: true }) {
  const accounts = memoryAccounts()
  const fake = fakeHttp(routes)
  const accountId = ascAccountId(credentials.issuerId, credentials.keyId)
  const project = {
    id: 'p1',
    settings: {
      appStore: { accountId, appId: 'app1', appName: 'Demo', bundleId: 'dev.demo', ...link }
    }
  }
  const appStore = new AppStoreService({
    store: accounts,
    cipher,
    projects: () => [project],
    http: fake.http,
    now: () => new Date('2026-12-02T00:00:00Z')
  })
  return { appStore, accounts, calls: fake.calls, accountId }
}

test('adding an account checks the key with Apple and stores it encrypted', async () => {
  const { appStore, accounts, accountId } = service({
    'GET /v1/apps': { data: [{ type: 'apps', id: 'app1', attributes: { name: 'Demo' } }] }
  })
  const list = await appStore.addAccount({ name: '', ...credentials })
  assert.deepEqual(list, [
    {
      id: accountId,
      name: 'ABC123DEFG',
      issuerId: credentials.issuerId,
      keyId: 'ABC123DEFG',
      appCount: 1,
      addedAt: '2026-12-02T00:00:00.000Z'
    }
  ])
  const row = accounts.get(accountId)
  assert.notEqual(row.privateKey, privateKey)
  assert.equal((await cipher.decrypt(row.privateKey)).plain, privateKey)
  await assert.rejects(
    appStore.addAccount({ name: '', ...credentials, privateKey: 'x'.repeat(200) }),
    {
      code: 'asc_invalid_key'
    }
  )
})

test('a rejected key is not saved', async () => {
  const { appStore, accounts } = service({
    'GET /v1/apps': () => json({ errors: [{ title: 'Unauthorized' }] }, 401)
  })
  await assert.rejects(appStore.addAccount({ name: '', ...credentials }), {
    code: 'asc_auth_failed'
  })
  assert.deepEqual(accounts.all(), [])
})

async function withAccount(routes, link) {
  const setup = service({ 'GET /v1/apps': { data: [] }, ...routes }, link)
  await setup.appStore.addAccount({ name: 'Mine', ...credentials })
  setup.calls.length = 0
  return setup
}

test('distributing to an external group sets What to Test, adds groups, and asks for review', async () => {
  const { appStore, calls } = await withAccount({
    'GET /v1/apps/app1/betaGroups': groups,
    'GET /v1/betaGroups/g-ext/betaTesters': testers,
    'GET /v1/betaGroups/g-int/betaTesters': testers,
    'GET /v1/builds/b1/betaBuildLocalizations': { data: [] },
    'POST /v1/betaBuildLocalizations': () => new Response(null, { status: 201 }),
    'POST /v1/builds/b1/relationships/betaGroups': () => new Response(null, { status: 204 }),
    'GET /v1/builds/b1/buildBetaDetail': {
      data: {
        type: 'buildBetaDetails',
        id: 'b1',
        attributes: { externalBuildState: 'READY_FOR_BETA_SUBMISSION' }
      }
    },
    'POST /v1/betaAppReviewSubmissions': () => new Response(null, { status: 204 })
  })
  const result = await appStore.distribute({
    projectId: 'p1',
    buildId: 'b1',
    groupIds: ['g-int', 'g-ext'],
    whatToTest: 'Try the new search.'
  })
  assert.deepEqual(result, { submittedForReview: true })
  const writes = calls.filter((call) => call.method !== 'GET')
  assert.deepEqual(
    writes.map((call) => `${call.method} ${new URL(call.url).pathname}`),
    [
      'POST /v1/betaBuildLocalizations',
      'POST /v1/builds/b1/relationships/betaGroups',
      'POST /v1/betaAppReviewSubmissions'
    ]
  )
  assert.deepEqual(writes[0].body.data.attributes, {
    locale: 'en-US',
    whatsNew: 'Try the new search.'
  })
  assert.deepEqual(writes[1].body.data, [
    { type: 'betaGroups', id: 'g-int' },
    { type: 'betaGroups', id: 'g-ext' }
  ])
})

test('distributing to internal groups only never asks for Beta App Review', async () => {
  const { appStore, calls } = await withAccount({
    'GET /v1/apps/app1/betaGroups': groups,
    'GET /v1/betaGroups/g-ext/betaTesters': testers,
    'GET /v1/betaGroups/g-int/betaTesters': testers,
    'POST /v1/builds/b1/relationships/betaGroups': () => new Response(null, { status: 204 })
  })
  const result = await appStore.distribute({
    projectId: 'p1',
    buildId: 'b1',
    groupIds: ['g-int'],
    whatToTest: ''
  })
  assert.deepEqual(result, { submittedForReview: false })
  assert.deepEqual(
    calls.filter((call) => call.method !== 'GET').map((call) => new URL(call.url).pathname),
    ['/v1/builds/b1/relationships/betaGroups']
  )
})

test('distributing refuses a group the app does not have', async () => {
  const { appStore, calls } = await withAccount({
    'GET /v1/apps/app1/betaGroups': groups,
    'GET /v1/betaGroups/g-ext/betaTesters': testers,
    'GET /v1/betaGroups/g-int/betaTesters': testers
  })
  await assert.rejects(
    appStore.distribute({ projectId: 'p1', buildId: 'b1', groupIds: ['g-gone'], whatToTest: '' }),
    { code: 'invalid_request' }
  )
  assert.equal(calls.filter((call) => call.method !== 'GET').length, 0)
})

test('a project that has App Store Connect off or a removed account says so', async () => {
  const off = await withAccount({}, { enabled: false })
  await assert.rejects(off.appStore.overview('p1'), { code: 'asc_not_enabled' })
  const gone = await withAccount({})
  gone.appStore.removeAccount(gone.accountId)
  await assert.rejects(gone.appStore.overview('p1'), { code: 'asc_account_missing' })
})

test('overview reads builds, groups, versions, and reviews in the panel shapes', async () => {
  const { appStore } = await withAccount({
    'GET /v1/builds': {
      data: [
        {
          type: 'builds',
          id: 'b1',
          attributes: {
            version: '42',
            uploadedDate: '2026-12-01T10:00:00Z',
            processingState: 'VALID'
          },
          relationships: {
            preReleaseVersion: { data: { type: 'preReleaseVersions', id: 'v1' } },
            buildBetaDetail: { data: { type: 'buildBetaDetails', id: 'd1' } },
            betaBuildLocalizations: { data: [{ type: 'betaBuildLocalizations', id: 'l1' }] },
            betaGroups: { data: [{ type: 'betaGroups', id: 'g-int' }] }
          }
        }
      ],
      included: [
        { type: 'preReleaseVersions', id: 'v1', attributes: { version: '1.2.0' } },
        {
          type: 'buildBetaDetails',
          id: 'd1',
          attributes: {
            internalBuildState: 'IN_BETA_TESTING',
            externalBuildState: 'READY_FOR_BETA_SUBMISSION'
          }
        },
        {
          type: 'betaBuildLocalizations',
          id: 'l1',
          attributes: { locale: 'en-US', whatsNew: 'Fixes' }
        }
      ]
    },
    'GET /v1/apps/app1/betaGroups': groups,
    'GET /v1/betaGroups/g-ext/betaTesters': testers,
    'GET /v1/betaGroups/g-int/betaTesters': testers,
    'GET /v1/apps/app1/appStoreVersions': {
      data: [
        {
          type: 'appStoreVersions',
          id: 's1',
          attributes: {
            versionString: '1.1.0',
            appVersionState: 'IN_REVIEW',
            createdDate: '2026-11-30T00:00:00Z'
          }
        }
      ]
    },
    'GET /v1/apps/app1/customerReviews': {
      data: [
        {
          type: 'customerReviews',
          id: 'r1',
          attributes: {
            rating: 2,
            title: 'Slow',
            body: 'Takes a while',
            reviewerNickname: 'sam',
            createdDate: '2026-11-29T00:00:00Z',
            territory: 'USA'
          },
          relationships: { response: { data: { type: 'customerReviewResponses', id: 'rr1' } } }
        }
      ],
      included: [
        {
          type: 'customerReviewResponses',
          id: 'rr1',
          attributes: { responseBody: 'Thanks!', state: 'PENDING_PUBLISH' }
        }
      ]
    }
  })
  const overview = await appStore.overview('p1')
  assert.deepEqual(overview.builds, [
    {
      id: 'b1',
      version: '1.2.0',
      buildNumber: '42',
      uploadedAt: '2026-12-01T10:00:00Z',
      processing: 'valid',
      internal: 'ready',
      external: 'ready',
      whatToTest: 'Fixes',
      groupIds: ['g-int']
    }
  ])
  assert.deepEqual(
    overview.groups.map((group) => [group.id, group.internal, group.testers]),
    [
      ['g-int', true, 3],
      ['g-ext', false, 3]
    ]
  )
  assert.equal(overview.versions[0].state, 'in_review')
  assert.deepEqual(overview.reviews[0].response, { body: 'Thanks!', pending: true })
})
