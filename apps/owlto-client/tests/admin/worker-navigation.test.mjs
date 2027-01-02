import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// Supply only the stores the panel reads. Render the first frame without running IPC effects.
const stores =
  'data:text/javascript,' +
  encodeURIComponent(`
  const store = () => {
    const state = {}
    return Object.assign(select => select(state), {getState:()=>state})
  }
  export const useAppStore=store(), useRouterStore=store(), useRemoteStore=store(), useFleetStore=store()
`)
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.includes('/src/renderer/')) {
      if (['../app/store', './store', '../remote/store', '../remote/fleet'].includes(specifier))
        return { shortCircuit: true, url: stores }
      if (specifier === '@owlto/sdk/shared/app')
        return next(
          new URL('../../../../packages/owlto-sdk/src/shared/app.ts', import.meta.url).href,
          context
        )
      if (specifier.startsWith('.')) return next(`${specifier}.ts`, context)
    }
    if (
      specifier.startsWith('.') &&
      specifier.endsWith('.js') &&
      context.parentURL?.includes('/owlto-sdk/src/')
    )
      return next(`${specifier.slice(0, -3)}.ts`, context)
    return next(specifier, context)
  }
})
const { useAppStore, useRouterStore, useRemoteStore, useFleetStore } = await import(stores)
const { openWorker } = await import('../../src/renderer/src/router/open-worker.ts')
const { usePanelWorker, useTabWorker } = await import(
  '../../src/renderer/src/router/panel-worker.ts'
)
const { useViewingStore } = await import('../../src/renderer/src/remote/viewing.ts')
hooks.deregister()

test('a worker stays visible when its Mac drops offline before or during navigation', async () => {
  const worker = { id: 'w', routerId: 'r', sessionId: 's', status: 'idle' }
  const target = { workerId: 'w', routerId: 'r' }
  const device = { deviceId: 'peer', status: 'offline' }
  const router = useRouterStore.getState()
  const app = useAppStore.getState()
  Object.assign(router, {
    workers: [],
    routers: [],
    showPanel: (panel) => {
      router.panel = panel
    }
  })
  Object.assign(app, {
    sessions: [],
    projects: [],
    viewDevice: async (deviceId) => {
      useViewingStore.setState({ deviceId })
      device.status = 'offline'
    }
  })
  useRemoteStore.getState().overview = { devices: [device] }
  useFleetStore.getState().remote = { peer: { workers: [worker], routers: [], projects: [] } }
  function Panel() {
    const panel = usePanelWorker(router.panel)
    assert.equal(useTabWorker('w', 'peer'), worker)
    assert.equal(panel?.worker, worker)
    assert.equal(panel.sessionState, 'failed')
    return null
  }
  for (const status of ['offline', 'online']) {
    device.status = status
    router.panel = null
    await openWorker(target, 'peer')
    assert.equal(useViewingStore.getState().deviceId, status === 'offline' ? null : 'peer')
    assert.deepEqual(router.panel, { kind: 'worker', workerId: 'w', device: 'peer' })
    renderToStaticMarkup(createElement(Panel))
  }
})

test('opening a local or paired worker follows the winning device switch only', async () => {
  const router = useRouterStore.getState()
  const app = useAppStore.getState()
  const target = { workerId: 'w', routerId: 'r' }
  const panels = []
  const threads = []
  useViewingStore.setState({ deviceId: null })
  useRemoteStore.getState().overview = { devices: [{ deviceId: 'peer', status: 'online' }] }
  Object.assign(router, {
    workers: [{ id: 'w', status: 'running' }],
    showPanel: (panel) => panels.push(panel)
  })
  Object.assign(app, {
    showThread: (id) => threads.push(id),
    viewDevice: async (deviceId) => useViewingStore.setState({ deviceId })
  })
  for (const owner of [null, 'peer', null]) {
    await openWorker(target, owner)
    assert.equal(useViewingStore.getState().deviceId, owner)
    assert.deepEqual(threads.splice(0), ['r'])
    assert.deepEqual(panels.splice(0), [{ kind: 'worker', workerId: 'w' }])
  }
  const opening = openWorker(target, 'peer')
  useViewingStore.setState({ deviceId: null })
  await opening
  assert.deepEqual(threads, [])
  assert.deepEqual(panels, [])
})
