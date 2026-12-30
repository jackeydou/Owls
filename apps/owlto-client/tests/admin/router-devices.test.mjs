import assert from 'node:assert/strict'
import test from 'node:test'
import { loadRuntime } from '../fixtures/helpers.mjs'
import { harness, scriptedEngine, send, waitFor } from '../fixtures/router-harness.mjs'

const { DeviceDirectoryCache } = loadRuntime()

const MAC_B = {
  deviceId: 'device-b',
  name: 'iMac',
  online: true,
  contents: {
    projects: [{ name: 'Owlto website', description: 'The marketing site.' }],
    miniapps: ['Grammar']
  }
}

function openWithDevices(t, list, handoff, options = {}) {
  const { engine, factory } = scriptedEngine()
  const h = harness([], { factory, ...options })
  if (list)
    h.service.attachDevices({
      devices: () => list,
      refresh: async () => {},
      handoff: () => handoff
    })
  t.after(() => h.service.close())
  return { ...h, engine }
}

test('the Router reads which projects and mini apps live on the other Macs', async (t) => {
  const { service, router, engine } = openWithDevices(t, [MAC_B], false)
  send(service, router, 'Fix the Owlto website footer')
  await waitFor(() => engine.runs.length === 1, 'first batch')
  const text = engine.runs[0].text
  assert.match(text, /The user's other Macs/)
  assert.match(
    text,
    /- iMac · device-b · online\n {2}Projects: Owlto website \(The marketing site\.\)\n {2}Mini apps: Grammar/
  )
  assert.match(text, /do not dispatch a worker for it/)
  assert.doesNotMatch(text, /suggest_device/, 'no hand-off while collaboration is off')
  assert.ok(!engine.tools.some((tool) => tool.name === 'suggest_device'))
})

test('with collaboration on, suggest_device puts a send-it-there card in the thread', async (t) => {
  const { service, router, current, engine } = openWithDevices(t, [MAC_B], true)
  let result = null
  engine.onRun = async (_input, tools) => {
    const tool = tools.find((tool) => tool.name === 'suggest_device')
    result = JSON.parse(await tool.execute({ device: 'imac', reason: 'Owlto website is on iMac.' }))
  }
  send(service, router, 'Fix the Owlto website footer')
  await waitFor(() => engine.runs.length === 1 && result, 'first batch')
  assert.match(engine.runs[0].text, /call suggest_device/i)
  assert.deepEqual(result, { shown: true, device: 'iMac' })
  const items = current().items
  const user = items.find((item) => item.kind === 'user')
  const handoff = items.find((item) => item.kind === 'handoff')
  assert.equal(handoff.text, 'Owlto website is on iMac.')
  assert.deepEqual(handoff.handoff, { deviceId: 'device-b', name: 'iMac', itemId: user.id })
})

test('a Mac from an older Owlto with a named assistant is listed and handed off by that name', async (t) => {
  const named = {
    ...MAC_B,
    contents: {
      ...MAC_B.contents,
      assistant: { name: 'Miso', owl: 'scops', color: 'navy', deviceName: 'iMac' }
    }
  }
  const { service, router, current, engine } = openWithDevices(t, [named], true)
  let result = null
  engine.onRun = async (_input, tools) => {
    const tool = tools.find((tool) => tool.name === 'suggest_device')
    result = JSON.parse(await tool.execute({ device: 'miso', reason: 'Owlto website is there.' }))
  }
  send(service, router, 'Fix the Owlto website footer')
  await waitFor(() => engine.runs.length === 1 && result, 'first batch')
  assert.match(engine.runs[0].text, /- Miso \(on iMac\) · device-b · online/)
  assert.deepEqual(result, { shown: true, device: 'Miso' })
  assert.equal(current().items.find((item) => item.kind === 'handoff').handoff.name, 'Miso')
})

test('the Router knows its own device, refuses unknown handoffs, and omits handoff with no other Macs', async (t) => {
  const own = openWithDevices(t, null, false, {
    host: { assistant: { name: 'Studio', owl: 'router', color: 'coral', deviceName: 'Studio' } }
  })
  send(own.service, own.router, 'hello')
  await waitFor(() => own.engine.runs.length === 1, 'own batch')
  assert.match(own.engine.runs[0].text, /You run on the device Studio\./)

  const unknown = openWithDevices(t, [MAC_B], true)
  let result = null
  unknown.engine.onRun = async (_input, tools) => {
    const tool = tools.find((tool) => tool.name === 'suggest_device')
    result = JSON.parse(await tool.execute({ device: 'Mac mini', reason: 'It is there.' }))
  }
  send(unknown.service, unknown.router, 'Hello')
  await waitFor(() => result, 'unknown batch')
  assert.equal(result.shown, false)
  assert.ok(!unknown.current().items.some((item) => item.kind === 'handoff'))

  const empty = openWithDevices(t, [], true)
  send(empty.service, empty.router, 'Hello')
  await waitFor(() => empty.engine.runs.length === 1, 'empty batch')
  assert.doesNotMatch(empty.engine.runs[0].text, /other Macs/)
  assert.ok(!empty.engine.tools.some((tool) => tool.name === 'suggest_device'))
})

test('the directory reads online Macs, keeps what it knew, and reads again once stale', async () => {
  let clock = 0
  const online = new Set(['b'])
  const reads = []
  let fail = false
  const cache = new DeviceDirectoryCache({
    enabled: () => true,
    now: () => clock,
    transport: {
      hosts: () => [
        { deviceId: 'c', name: 'Mac mini' },
        { deviceId: 'b', name: 'iMac' }
      ],
      online: (id) => online.has(id),
      directory: async (id) => {
        reads.push(id)
        if (fail) throw new Error('offline')
        return { projects: [{ name: `Project ${clock}`, description: '' }], miniapps: [] }
      }
    }
  })
  await cache.refresh()
  assert.deepEqual(reads, ['b'], 'only online Macs are read')
  assert.deepEqual(
    cache.devices().map((d) => [d.name, d.online, d.contents?.projects[0].name ?? null]),
    [
      ['iMac', true, 'Project 0'],
      ['Mac mini', false, null]
    ]
  )
  clock = 30_000
  await cache.refresh()
  assert.deepEqual(reads, ['b'], 'a fresh read is kept')
  clock = 60_000
  fail = true
  await cache.refresh()
  assert.deepEqual(reads, ['b', 'b'], 'a stale read is read again')
  assert.equal(cache.devices()[0].contents.projects[0].name, 'Project 0', 'a failed read keeps it')
  fail = false
  await cache.refresh()
  assert.equal(cache.devices()[0].contents.projects[0].name, 'Project 60000')

  const disabled = new DeviceDirectoryCache({
    enabled: () => false,
    transport: {
      hosts: () => [{ deviceId: 'b', name: 'iMac' }],
      online: () => true,
      directory: async () => ({ projects: [], miniapps: [] })
    }
  })
  await disabled.refresh()
  assert.deepEqual(disabled.devices(), [])
})
