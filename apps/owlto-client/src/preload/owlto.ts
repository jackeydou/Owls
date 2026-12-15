import { createOwltoApi } from '@owlto/sdk/client/owlto-api.js'
import {
  SIMULATOR_STREAM_MESSAGE,
  type SimulatorStreamEnvelope
} from '@owlto/sdk/shared/simulator-stream.js'
import { contextBridge, ipcRenderer } from 'electron'

const api = createOwltoApi(
  {
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
    on: (channel, listener) => {
      const handler = (_: Electron.IpcRendererEvent, payload: Parameters<typeof listener>[0]) =>
        listener(payload)
      ipcRenderer.on(channel, handler)
      return () => ipcRenderer.removeListener(channel, handler)
    }
  },
  { browserSurface: 'native' }
)
// A stream port cannot cross the context bridge, so it goes to the page as a window message.
ipcRenderer.on(SIMULATOR_STREAM_MESSAGE, (event, udid: string) => {
  const envelope: SimulatorStreamEnvelope = { type: SIMULATOR_STREAM_MESSAGE, udid }
  window.postMessage(envelope, window.location.origin, event.ports)
})
contextBridge.exposeInMainWorld('owlto', api)
contextBridge.exposeInMainWorld(
  'owltoPlatform',
  ['darwin', 'win32', 'linux'].includes(process.platform) ? process.platform : 'other'
)
