import assert from 'node:assert/strict'
import { createHash, createPublicKey, generateKeyPairSync, verify } from 'node:crypto'
import { createRequire } from 'node:module'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import { cipher } from '../fixtures/router-store.mjs'

const require = createRequire(import.meta.url)
const {
  AppStoreWatcher,
  appStoreChanges,
  changeNotice,
  parseSalesReport,
  productKind,
  reportDates,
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
    calls.push({
      method,
      url,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : (init.body ?? null)
    })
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
      vendorNumber: null,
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
  assert.equal(overview.versions[0].platform, 'IOS')
  assert.equal(overview.versions[0].build, null)
  assert.deepEqual(overview.reviews[0].response, { body: 'Thanks!', pending: true })
})

const created = (type, id) => () => json({ data: { type, id } }, 201)
const empty = () => new Response(null, { status: 204 })
const versionDoc = (attributes, relationships = {}, included = []) => ({
  data: {
    type: 'appStoreVersions',
    id: 'v1',
    attributes: {
      platform: 'IOS',
      versionString: '1.3.0',
      appVersionState: 'PREPARE_FOR_SUBMISSION',
      createdDate: '2026-12-01T00:00:00Z',
      releaseType: 'AFTER_APPROVAL',
      copyright: '2026 Demo',
      ...attributes
    },
    relationships
  },
  included
})
const withBuild = versionDoc({}, { build: { data: { type: 'builds', id: 'b1' } } }, [
  { type: 'builds', id: 'b1', attributes: { version: '42' } }
])
const writes = (calls) =>
  calls
    .filter((call) => call.method !== 'GET')
    .map((call) => `${call.method} ${new URL(call.url).pathname}`)

test('submitting a version creates a submission, adds the version, and submits it', async () => {
  const { appStore, calls } = await withAccount({
    'GET /v1/appStoreVersions/v1': withBuild,
    'GET /v1/reviewSubmissions': { data: [] },
    'POST /v1/reviewSubmissions': created('reviewSubmissions', 'rs1'),
    'POST /v1/reviewSubmissionItems': created('reviewSubmissionItems', 'i1'),
    'PATCH /v1/reviewSubmissions/rs1': empty
  })
  await appStore.versionAction({ projectId: 'p1', versionId: 'v1', action: 'submit' })
  assert.deepEqual(writes(calls), [
    'POST /v1/reviewSubmissions',
    'POST /v1/reviewSubmissionItems',
    'PATCH /v1/reviewSubmissions/rs1'
  ])
  const query = new URL(calls.find((call) => call.url.includes('/v1/reviewSubmissions?')).url)
  assert.equal(query.searchParams.get('filter[app]'), 'app1')
  assert.equal(query.searchParams.get('filter[state]'), 'READY_FOR_REVIEW')
  assert.deepEqual(calls.at(-1).body.data.attributes, { submitted: true })
})

test('submitting reuses the draft submission that already holds the version', async () => {
  const { appStore, calls } = await withAccount({
    'GET /v1/appStoreVersions/v1': withBuild,
    'GET /v1/reviewSubmissions': { data: [{ type: 'reviewSubmissions', id: 'rs9' }] },
    'GET /v1/reviewSubmissions/rs9/items': {
      data: [
        {
          type: 'reviewSubmissionItems',
          id: 'i9',
          relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: 'v1' } } }
        }
      ]
    },
    'PATCH /v1/reviewSubmissions/rs9': empty
  })
  await appStore.versionAction({ projectId: 'p1', versionId: 'v1', action: 'submit' })
  assert.deepEqual(writes(calls), ['PATCH /v1/reviewSubmissions/rs9'])
})

test('a version without a build is not submitted', async () => {
  const { appStore, calls } = await withAccount({
    'GET /v1/appStoreVersions/v1': versionDoc({})
  })
  await assert.rejects(
    appStore.versionAction({ projectId: 'p1', versionId: 'v1', action: 'submit' }),
    { code: 'invalid_request' }
  )
  assert.deepEqual(writes(calls), [])
})

test('removing from review cancels only the submission that holds the version', async () => {
  const { appStore, calls } = await withAccount({
    'GET /v1/appStoreVersions/v1': versionDoc({ appVersionState: 'WAITING_FOR_REVIEW' }),
    'GET /v1/reviewSubmissions': {
      data: [
        { type: 'reviewSubmissions', id: 'other' },
        { type: 'reviewSubmissions', id: 'mine' }
      ]
    },
    'GET /v1/reviewSubmissions/other/items': { data: [] },
    'GET /v1/reviewSubmissions/mine/items': {
      data: [
        {
          type: 'reviewSubmissionItems',
          id: 'i1',
          relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: 'v1' } } }
        }
      ]
    },
    'PATCH /v1/reviewSubmissions/mine': empty
  })
  await appStore.versionAction({ projectId: 'p1', versionId: 'v1', action: 'cancel_review' })
  assert.deepEqual(writes(calls), ['PATCH /v1/reviewSubmissions/mine'])
  assert.deepEqual(calls.at(-1).body.data.attributes, { canceled: true })
})

test('phased release steps need a phased release and set its state', async () => {
  const live = versionDoc(
    { appVersionState: 'READY_FOR_DISTRIBUTION' },
    {
      appStoreVersionPhasedRelease: { data: { type: 'appStoreVersionPhasedReleases', id: 'ph1' } }
    },
    [
      {
        type: 'appStoreVersionPhasedReleases',
        id: 'ph1',
        attributes: { phasedReleaseState: 'ACTIVE', currentDayNumber: 3 }
      }
    ]
  )
  const { appStore, calls } = await withAccount({
    'GET /v1/appStoreVersions/v1': live,
    'PATCH /v1/appStoreVersionPhasedReleases/ph1': empty
  })
  await appStore.versionAction({ projectId: 'p1', versionId: 'v1', action: 'pause_phased' })
  assert.deepEqual(calls.at(-1).body.data.attributes, { phasedReleaseState: 'PAUSED' })
  const prepared = await withAccount({ 'GET /v1/appStoreVersions/v1': versionDoc({}) })
  await assert.rejects(
    prepared.appStore.versionAction({ projectId: 'p1', versionId: 'v1', action: 'resume_phased' }),
    { code: 'invalid_request' }
  )
})

test('saving a version patches only what changed and clears an empty URL with null', async () => {
  const { appStore, calls } = await withAccount({
    'GET /v1/appStoreVersions/v1': versionDoc({}),
    'PATCH /v1/appStoreVersions/v1': empty,
    'POST /v1/appStoreVersionPhasedReleases': created('appStoreVersionPhasedReleases', 'ph1'),
    'PATCH /v1/appStoreVersionLocalizations/l1': empty,
    'GET /v1/appStoreVersions/v1/appStoreVersionLocalizations': {
      data: [
        { type: 'appStoreVersionLocalizations', id: 'l2', attributes: { locale: 'zh-Hans' } },
        { type: 'appStoreVersionLocalizations', id: 'l1', attributes: { locale: 'en-US' } }
      ]
    }
  })
  const detail = await appStore.saveVersion({
    projectId: 'p1',
    versionId: 'v1',
    buildId: 'b2',
    releaseType: 'manual',
    phased: true,
    localizations: [{ id: 'l1', whatsNew: '  Faster search.  ', marketingUrl: '' }, { id: 'l2' }]
  })
  assert.deepEqual(writes(calls), [
    'PATCH /v1/appStoreVersions/v1',
    'POST /v1/appStoreVersionPhasedReleases',
    'PATCH /v1/appStoreVersionLocalizations/l1'
  ])
  const [version, phased, localization] = calls.filter((call) => call.method !== 'GET')
  assert.deepEqual(version.body.data.attributes, { releaseType: 'MANUAL' })
  assert.deepEqual(version.body.data.relationships.build.data, { type: 'builds', id: 'b2' })
  assert.equal(phased.body.data.attributes.phasedReleaseState, 'INACTIVE')
  assert.deepEqual(localization.body.data.attributes, {
    whatsNew: 'Faster search.',
    marketingUrl: null
  })
  assert.deepEqual(
    detail.localizations.map((item) => item.locale),
    ['en-US', 'zh-Hans']
  )
})

test('a screenshot uploads in parts, commits with its checksum, and lands in a new set', async () => {
  const data = new Uint8Array(10).map((_, index) => index)
  const parts = []
  const reservation = {
    data: {
      type: 'appScreenshots',
      id: 'shot1',
      attributes: {
        uploadOperations: [
          {
            method: 'PUT',
            url: 'https://upload.example/part1',
            offset: 0,
            length: 6,
            requestHeaders: [{ name: 'Content-Type', value: 'image/png' }]
          },
          { method: 'PUT', url: 'https://upload.example/part2', offset: 6, length: 4 }
        ]
      }
    }
  }
  const { appStore, calls } = await withAccount({
    'GET /v1/appStoreVersionLocalizations/l1/appScreenshotSets': { data: [] },
    'POST /v1/appScreenshotSets': created('appScreenshotSets', 'set1'),
    'POST /v1/appScreenshots': () => json(reservation, 201),
    'PUT /part1': (url) => {
      parts.push(url)
      return empty()
    },
    'PUT /part2': (url) => {
      parts.push(url)
      return empty()
    },
    'PATCH /v1/appScreenshots/shot1': empty
  })
  await appStore.uploadScreenshot({
    projectId: 'p1',
    localizationId: 'l1',
    displayType: 'APP_IPHONE_67',
    fileName: 'home.png',
    data
  })
  assert.deepEqual(writes(calls), [
    'POST /v1/appScreenshotSets',
    'POST /v1/appScreenshots',
    'PUT /part1',
    'PUT /part2',
    'PATCH /v1/appScreenshots/shot1'
  ])
  const uploads = calls.filter((call) => call.method === 'PUT')
  assert.deepEqual([...uploads[0].body], [0, 1, 2, 3, 4, 5])
  assert.deepEqual([...uploads[1].body], [6, 7, 8, 9])
  assert.deepEqual(calls.findLast((call) => call.method === 'PATCH').body.data.attributes, {
    uploaded: true,
    sourceFileChecksum: createHash('md5').update(data).digest('hex')
  })
  assert.equal(parts.length, 2)
})

test('a failed screenshot upload deletes its reservation', async () => {
  const { appStore, calls } = await withAccount({
    'GET /v1/appStoreVersionLocalizations/l1/appScreenshotSets': {
      data: [
        {
          type: 'appScreenshotSets',
          id: 'set1',
          attributes: { screenshotDisplayType: 'APP_IPHONE_67' }
        }
      ]
    },
    'POST /v1/appScreenshots': () =>
      json(
        {
          data: {
            type: 'appScreenshots',
            id: 'shot1',
            attributes: {
              uploadOperations: [
                { method: 'PUT', url: 'https://upload.example/part1', offset: 0, length: 3 }
              ]
            }
          }
        },
        201
      ),
    'PUT /part1': () => new Response('nope', { status: 500 }),
    'DELETE /v1/appScreenshots/shot1': empty
  })
  await assert.rejects(
    appStore.uploadScreenshot({
      projectId: 'p1',
      localizationId: 'l1',
      displayType: 'APP_IPHONE_67',
      fileName: 'home.png',
      data: new Uint8Array([1, 2, 3])
    }),
    { code: 'asc_request_failed' }
  )
  assert.deepEqual(writes(calls), [
    'POST /v1/appScreenshots',
    'PUT /part1',
    'DELETE /v1/appScreenshots/shot1'
  ])
})

test('screenshot sets keep Apple’s order and build thumbnails from the template', async () => {
  const { appStore } = await withAccount({
    'GET /v1/appStoreVersionLocalizations/l1/appScreenshotSets': {
      data: [
        {
          type: 'appScreenshotSets',
          id: 'set1',
          attributes: { screenshotDisplayType: 'APP_IPHONE_67' },
          relationships: {
            appScreenshots: {
              data: [
                { type: 'appScreenshots', id: 's2' },
                { type: 'appScreenshots', id: 's1' }
              ]
            }
          }
        }
      ],
      included: [
        {
          type: 'appScreenshots',
          id: 's1',
          attributes: {
            fileName: 'b.png',
            assetDeliveryState: { state: 'UPLOAD_COMPLETE' },
            imageAsset: null
          }
        },
        {
          type: 'appScreenshots',
          id: 's2',
          attributes: {
            fileName: 'a.png',
            assetDeliveryState: { state: 'COMPLETE' },
            imageAsset: {
              templateUrl: 'https://is1-ssl.mzstatic.com/x/{w}x{h}bb.{f}',
              width: 1290,
              height: 2796
            }
          }
        }
      ]
    }
  })
  const [set] = await appStore.screenshots('p1', 'l1')
  assert.deepEqual(set.screenshots, [
    {
      id: 's2',
      fileName: 'a.png',
      thumbnailUrl: 'https://is1-ssl.mzstatic.com/x/240x520bb.png',
      state: 'ready'
    },
    { id: 's1', fileName: 'b.png', thumbnailUrl: null, state: 'processing' }
  ])
})

const SALES_HEADER = [
  'Provider',
  'SKU',
  'Title',
  'Product Type Identifier',
  'Units',
  'Developer Proceeds',
  'Begin Date',
  'Currency of Proceeds',
  'Apple Identifier',
  'Parent Identifier'
].join('\t')
const salesLine = (sku, type, units, proceeds, currency, appleId, parent = '') =>
  ['APPLE', sku, 'Demo', type, units, proceeds, '11/30/2026', currency, appleId, parent].join('\t')

test('sales reports parse by header and sort product types', () => {
  const rows = parseSalesReport(
    `${SALES_HEADER}\n${salesLine('demo', '1F', '3', '0.7', 'USD', 'app1')}\n\n`
  )
  assert.deepEqual(rows, [
    { appleId: 'app1', parentId: '', productType: '1F', units: 3, proceeds: 0.7, currency: 'USD' }
  ])
  assert.deepEqual(parseSalesReport('not a report'), [])
  assert.equal(productKind('1'), 'download')
  assert.equal(productKind('F1-B'), 'download')
  assert.equal(productKind('7T'), 'update')
  assert.equal(productKind('3F'), 'redownload')
  assert.equal(productKind('IAY'), 'purchase')
  assert.equal(productKind('XX'), 'other')
})

test('report dates are the last days before today in Pacific time', () => {
  // 07:00 UTC on Dec 2 is still Dec 1 in California.
  assert.deepEqual(reportDates(new Date('2026-12-02T07:00:00Z'), 3), [
    '2026-11-28',
    '2026-11-29',
    '2026-11-30'
  ])
})

test('sales sum the app and its in-app purchases, skip other apps, and need a vendor number', async () => {
  const report = gzipSync(
    [
      SALES_HEADER,
      salesLine('demo', '1F', '5', '0.70', 'USD', 'app1'),
      salesLine('demo', '1F', '-1', '0.70', 'USD', 'app1'),
      salesLine('demo', '7F', '9', '0', 'USD', 'app1'),
      salesLine('demo.pro', 'IAY', '2', '2.10', 'EUR', 'iap9', 'demo'),
      salesLine('other', '1F', '50', '1.00', 'USD', 'app2')
    ].join('\n')
  )
  let reportCalls = 0
  const { appStore, accountId } = await withAccount({
    'GET /v1/apps/app1': { data: { type: 'apps', id: 'app1', attributes: { sku: 'demo' } } },
    'GET /v1/salesReports': (url) => {
      reportCalls++
      const date = new URL(url).searchParams.get('filter[reportDate]')
      return date === '2026-11-30'
        ? new Response(null, { status: 404 })
        : new Response(report, { headers: { 'content-type': 'application/a-gzip' } })
    }
  })
  await assert.rejects(appStore.sales('p1'), { code: 'asc_vendor_missing' })
  appStore.setVendorNumber({ accountId, vendorNumber: '85000000' })
  const sales = await appStore.sales('p1')
  assert.equal(sales.days.length, 7)
  assert.equal(sales.days[0].date, '2026-11-24')
  assert.deepEqual(sales.days.at(-1), {
    date: '2026-11-30',
    available: false,
    downloads: 0,
    updates: 0,
    redownloads: 0,
    purchases: 0
  })
  assert.deepEqual(sales.days[0], {
    date: '2026-11-24',
    available: true,
    downloads: 4,
    updates: 9,
    redownloads: 0,
    purchases: 2
  })
  assert.deepEqual(sales.proceeds, [
    { currency: 'EUR', amount: 25.2 },
    { currency: 'USD', amount: 16.8 }
  ])
  // Reports Apple has published are read once; the missing day is asked again.
  await appStore.sales('p1')
  assert.equal(reportCalls, 8)
})

const status = (overrides = {}) => ({
  app: { appName: 'Demo' },
  builds: [],
  versions: [],
  reviews: [],
  ...overrides
})
const build = (processing) => ({
  id: 'b1',
  version: '1.2.0',
  buildNumber: '42',
  processing
})
const version = (state) => ({ id: 'v1', versionString: '1.2.0', state })
const review = (id, rating) => ({ id, rating, title: `Review ${id}`, body: '' })

test('status changes: first poll is a baseline, then builds, review state, and low ratings', () => {
  assert.deepEqual(appStoreChanges(undefined, status({ builds: [build('valid')] })), [])
  const before = {
    builds: new Map([['b1', 'processing']]),
    versions: new Map([['v1', 'waiting_for_review']]),
    reviews: new Set(['r1'])
  }
  const changes = appStoreChanges(
    before,
    status({
      builds: [build('valid')],
      versions: [version('in_review')],
      reviews: [review('r1', 1), review('r2', 2), review('r3', 5)]
    })
  )
  assert.deepEqual(changes, [
    { kind: 'build_ready', build: '1.2.0 (42)' },
    { kind: 'version_state', version: '1.2.0', state: 'in_review' },
    { kind: 'low_review', rating: 2, title: 'Review r2' }
  ])
  assert.deepEqual(changeNotice('Demo', changes, 'en'), {
    title: 'Demo',
    body: 'Build 1.2.0 (42) is ready (+2 more)'
  })
  assert.deepEqual(changeNotice('Demo', [changes[1]], 'zh-CN'), {
    title: 'Demo',
    body: '版本 1.2.0 正在审核'
  })
  assert.equal(changeNotice('Demo', [], 'en'), null)
})

test('the watcher notifies after the baseline and starts over for a project turned off', async () => {
  let next = status({ builds: [build('processing')] })
  let watched = [{ id: 'p1' }]
  const notices = []
  const changed = []
  const watcher = new AppStoreWatcher({
    watched: () => watched,
    status: async () => next,
    language: () => 'en',
    notify: (projectId, notice) => notices.push([projectId, notice.body]),
    changed: (projectId) => changed.push(projectId)
  })
  await watcher.tick()
  assert.deepEqual(notices, [])
  next = status({ builds: [build('failed')] })
  await watcher.tick()
  assert.deepEqual(notices, [['p1', 'Build 1.2.0 (42) failed processing']])
  assert.deepEqual(changed, ['p1'])
  watched = []
  await watcher.tick()
  watched = [{ id: 'p1' }]
  next = status({ builds: [build('valid')] })
  await watcher.tick()
  assert.equal(notices.length, 1, 'a fresh baseline after being turned off')
  watcher.close()
})
