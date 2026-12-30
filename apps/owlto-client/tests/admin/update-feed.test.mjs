import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isNewerRelease,
  parseReleaseVersion,
  releaseChannel,
  remoteRouterAvailable,
  updateFeedEntrySchema,
  updateFeedUrl
} from '../../../../packages/owlto-sdk/src/shared/updates.ts'
import {
  deltaBases,
  feedDate,
  feedEntry,
  planFeedUpdates
} from '../../scripts/release-update-feed.mjs'

const sha = (character) => character.repeat(64)
const entry = (version) => ({
  version,
  name: `Owlto ${version}`,
  notes: '',
  pub_date: '2026-11-09T00:00:00Z',
  url: `https://github.com/jackeydou/Owls/releases/download/${version}/Owlto-${version}-arm64-mac.zip`,
  sha256: sha('a'),
  size: 1
})

test('version parsing, channel detection, ordering, and feed URLs follow CalVer and debug rules', () => {
  for (const [next, current, expected] of [
    ['2026.11.900', '2026.11.900-beta.1', true],
    ['2026.11.900-beta.1', '2026.11.900', false],
    ['2026.11.900-beta.2', '2026.11.900-beta.1', true],
    ['2026.11.1000-beta.1', '2026.11.900', true],
    ['2026.12.100', '2026.11.3100', true],
    ['2027.1.100', '2026.12.3100', true],
    ['2026.11.900', '2026.11.900', false],
    ['2026.11.901', '2026.11.900', true],
    ['2027.1.100-rc.1', '2026.11.900', false],
    ['2027.1.100', '0.0.0-dev', false],
    ['2026.11.1700-debug.58', '2026.11.1800-debug.57', true],
    ['2026.11.1800-debug.57', '2026.11.1800-debug.57', false],
    ['2026.11.1900', '2026.11.1800-debug.57', false],
    ['2026.11.1900-debug.60', '2026.11.1800', false]
  ])
    assert.equal(isNewerRelease(next, current), expected, `${next} vs ${current}`)
  for (const invalid of ['v2026.11.900', '2026.11.900-rc.1', '2026.11.1800-debug.57'])
    assert.equal(parseReleaseVersion(invalid), null, invalid)
  assert.equal(releaseChannel('2026.11.900-beta.1'), 'beta')
  assert.equal(releaseChannel('2026.11.900'), 'stable')
  assert.equal(releaseChannel('2026.11.1800-debug.57'), 'debug')
  assert.equal(
    updateFeedUrl('beta', 'arm64'),
    'https://github.com/jackeydou/Owls/releases/download/update-feed/owlto-beta-darwin-arm64.json'
  )
  // The beta feed moves beta users onto a newer stable build, which compiles it off.
  for (const [compiled, channel, expected] of [
    [false, 'beta', true],
    [false, 'stable', false],
    [false, null, false],
    [true, null, true]
  ])
    assert.equal(remoteRouterAvailable(compiled, channel), expected)
})

test('planFeedUpdates and deltaBases advance matching channels and reject older versions', () => {
  assert.deepEqual(
    planFeedUpdates('2026.11.900-beta.2', {
      stable: entry('2026.9.801'),
      beta: entry('2026.11.900-beta.1')
    }).map((u) => [u.channel, u.previous?.version]),
    [['beta', '2026.11.900-beta.1']]
  )
  assert.deepEqual(
    planFeedUpdates('2026.11.900', {
      stable: entry('2026.9.801'),
      beta: entry('2026.11.900-beta.2')
    }).map((u) => [u.channel, u.previous?.version]),
    [
      ['stable', '2026.9.801'],
      ['beta', '2026.11.900-beta.2']
    ]
  )
  assert.deepEqual(
    planFeedUpdates('2026.11.901', {
      stable: entry('2026.11.900'),
      beta: entry('2026.12.100-beta.1')
    }).map((u) => u.channel),
    ['stable']
  )
  const first = planFeedUpdates('2026.11.900-beta.2', { stable: null, beta: null })
  assert.deepEqual(first, [{ channel: 'beta', previous: null }])
  assert.deepEqual(deltaBases(first), [])
  assert.throws(
    () =>
      planFeedUpdates('2026.11.900-beta.1', { stable: null, beta: entry('2026.11.900-beta.1') }),
    /not newer/
  )
  assert.deepEqual(
    deltaBases([
      { channel: 'stable', previous: entry('2026.11.900') },
      { channel: 'beta', previous: entry('2026.11.900') }
    ]).map((base) => base.version),
    ['2026.11.900']
  )
  assert.deepEqual(
    planFeedUpdates('2026.11.1800-debug.58', { debug: entry('2026.11.1800-debug.57') }).map((u) => [
      u.channel,
      u.previous?.version
    ]),
    [['debug', '2026.11.1800-debug.57']]
  )
  assert.throws(() =>
    planFeedUpdates('2026.11.1800-debug.56', { debug: entry('2026.11.1800-debug.57') })
  )
})

test('feedEntry writes release and debug Squirrel.Mac entries with optional deltas', () => {
  const zip = { name: 'Owlto-2026.11.1000-arm64-mac.zip', sha256: sha('b'), size: 200 }
  const delta = {
    from_version: '2026.11.900',
    url: 'https://github.com/jackeydou/Owls/releases/download/2026.11.1000/Owlto-2026.11.900-to-2026.11.1000-arm64.delta',
    sha256: sha('c'),
    size: 20
  }
  const pubDate = feedDate(new Date('2026-11-10T08:30:15.123Z'))
  assert.equal(pubDate, '2026-11-10T08:30:15Z')
  const value = feedEntry({ version: '2026.11.1000', zip, notes: 'Notes', pubDate, delta })
  assert.equal(
    value.url,
    'https://github.com/jackeydou/Owls/releases/download/2026.11.1000/Owlto-2026.11.1000-arm64-mac.zip'
  )
  assert.deepEqual(value.delta, delta)
  assert.equal(updateFeedEntrySchema.safeParse(value).success, true)
  assert.equal(
    'delta' in feedEntry({ version: '2026.11.1000', zip, notes: '', pubDate, delta: undefined }),
    false
  )
  const debugZip = {
    name: 'Owlto-2026.11.1800-debug.58-arm64-mac.zip',
    sha256: sha('b'),
    size: 200
  }
  const debug = feedEntry({
    version: '2026.11.1800-debug.58',
    zip: debugZip,
    notes: '',
    pubDate: '2026-11-19T00:00:00Z'
  })
  assert.equal(
    debug.url,
    'https://github.com/jackeydou/Owls/releases/download/debug-builds/Owlto-2026.11.1800-debug.58-arm64-mac.zip'
  )
  assert.equal(updateFeedEntrySchema.safeParse(debug).success, true)
})
