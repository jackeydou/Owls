import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { harness, scriptedEngine, send, waitFor } from '../fixtures/router-harness.mjs'

const require = createRequire(import.meta.url)
const { DeviceDirectoryCache } = require('../../out/main/app/runtime.js')

const MAC_B = {
  deviceId: 'device-b',
  name: 'iMac',
  online: true,
  contents: {
    projects: [{ name: 'Owlto website', description: 'The marketing site.' }],
    miniapps: ['Grammar']
  }
}

function devices(list, handoff) {
  return { devices: () => list, refresh: async () => {}, handoff: () => handoff }
}

test('the Router reads which projects and mini apps live on the other Macs', async () => {
  const { engine, factory } = scriptedEngine()
  const h = harness([], { factory })
  h.service.attachDevices(devices([MAC_B], false))
  send(h.service, h.router, 'Fix the Owlto website footer')
  await waitFor(() => engine.runs.length === 1, 'first batch')
  const text = engine.runs[0].text
  assert.match(text, /The user's other Macs/)
  assert.match(
    text,
    /- iMac · device-b · online\n {2}Projects: Owlto website \(The marketing site\.\)\n {2}Mini apps: Grammar/
  )
  assert.match(text, /do not dispatch a worker for it/)
  assert.doesNotMatch(text, /suggest_device/, 'no hand-off while collaboration is off')
  assert.ok(!engine.tools.some((t) => t.name === 'suggest_device'))
  h.service.close()
})

test('with collaboration on, suggest_device puts a send-it-there card in the thread', async () => {
  const { engine, factory } = scriptedEngine()
  const h = harness([], { factory })
  h.service.attachDevices(devices([MAC_B], true))
  let result = null
  engine.onRun = async (_input, tools) => {
    const tool = tools.find((t) => t.name === 'suggest_device')
    result = JSON.parse(await tool.execute({ device: 'imac', reason: 'Owlto website is on iMac.' }))
  }
  send(h.service, h.router, 'Fix the Owlto website footer')
  await waitFor(() => engine.runs.length === 1 && result, 'first batch')
  assert.match(engine.runs[0].text, /call suggest_device/i)
  assert.deepEqual(result, { shown: true, device: 'iMac' })
  const items = h.current().items
  const user = items.find((item) => item.kind === 'user')
  const handoff = items.find((item) => item.kind === 'handoff')
  assert.equal(handoff.text, 'Owlto website is on iMac.')
  assert.deepEqual(handoff.handoff, { deviceId: 'device-b', name: 'iMac', itemId: user.id })
  h.service.close()
})

test('a Mac with a named assistant is listed and handed off by that name', async () => {
  const { engine, factory } = scriptedEngine()
  const h = harness([], { factory })
  const named = {
    ...MAC_B,
    contents: {
      ...MAC_B.contents,
      assistant: { name: 'Miso', owl: 'scops', color: 'navy', deviceName: 'iMac' }
    }
  }
  h.service.attachDevices(devices([named], true))
  let result = null
  engine.onRun = async (_input, tools) => {
    const tool = tools.find((t) => t.name === 'suggest_device')
    result = JSON.parse(await tool.execute({ device: 'miso', reason: 'Owlto website is there.' }))
  }
  send(h.service, h.router, 'Fix the Owlto website footer')
  await waitFor(() => engine.runs.length === 1 && result, 'first batch')
  assert.match(engine.runs[0].text, /- Miso \(on iMac\) · device-b · online/)
  assert.deepEqual(result, { shown: true, device: 'Miso' })
  const handoff = h.current().items.find((item) => item.kind === 'handoff')
  assert.equal(handoff.handoff.name, 'Miso')
  h.service.close()
})

test("the Router speaks as this device's assistant", async () => {
  const { engine, factory } = scriptedEngine()
  const h = harness([], {
    factory,
    host: { assistant: { name: 'Pip', owl: 'barn', color: 'coral', deviceName: 'MacBook Pro' } }
  })
  send(h.service, h.router, 'hello')
  await waitFor(() => engine.runs.length === 1, 'first batch')
  assert.match(engine.runs[0].text, /You are Pip, the user's assistant on the device MacBook Pro\./)
  h.service.close()
})

test('suggest_device refuses a Mac that is not in the list', async () => {
  const { engine, factory } = scriptedEngine()
  const h = harness([], { factory })
  h.service.attachDevices(devices([MAC_B], true))
  let result = null
  engine.onRun = async (_input, tools) => {
    const tool = tools.find((t) => t.name === 'suggest_device')
    result = JSON.parse(await tool.execute({ device: 'Mac mini', reason: 'It is there.' }))
  }
  send(h.service, h.router, 'Hello')
  await waitFor(() => result, 'first batch')
  assert.equal(result.shown, false)
  assert.ok(!h.current().items.some((item) => item.kind === 'handoff'))
  h.service.close()
})

test('no other Macs: no list and no suggest_device', async () => {
  const { engine, factory } = scriptedEngine()
  const h = harness([], { factory })
  h.service.attachDevices(devices([], true))
  send(h.service, h.router, 'Hello')
  await waitFor(() => engine.runs.length === 1, 'first batch')
  assert.doesNotMatch(engine.runs[0].text, /other Macs/)
  assert.ok(!engine.tools.some((t) => t.name === 'suggest_device'))
  h.service.close()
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
})

test('the directory lists nothing while Remote Router is off', async () => {
  const cache = new DeviceDirectoryCache({
    enabled: () => false,
    transport: {
      hosts: () => [{ deviceId: 'b', name: 'iMac' }],
      online: () => true,
      directory: async () => ({ projects: [], miniapps: [] })
    }
  })
  await cache.refresh()
  assert.deepEqual(cache.devices(), [])
})
