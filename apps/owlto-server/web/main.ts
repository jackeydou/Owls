import { createOwltoApi } from '@owlto/sdk/client/owlto-api.js'
import { showConnection, webHostUi } from './host-ui.js'
import { connectWebTransport, type WebTransport } from './transport.js'

let transport: WebTransport | null = null
transport = connectWebTransport(webHostUi(() => transport as WebTransport))
window.owlto = createOwltoApi(transport, { browserSurface: 'stream' })
window.owltoPlatform = 'linux'
document.documentElement.dataset.host = 'web'

/**
 * The renderer reads `window.owlto` while its modules load, so it is imported only after
 * the API is in place; a static import would run first.
 */
async function loadRenderer(): Promise<void> {
  await import('@renderer/main')
  if (transport) showConnection(transport)
}
void loadRenderer()
