import './assets/main.css'
import './app/i18n'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './app/App'
import { MiniappSurface } from './miniapps/MiniappSurface'

document.documentElement.dataset.platform = window.owltoPlatform

const rootEl = document.getElementById('root')
if (!rootEl) {
  throw new Error('Root element #root not found')
}
// A mini app's window and its floating panel load this page too, with `?surface=app|panel&app=<id>`,
// and show only that app.
const params = new URLSearchParams(window.location.search)
const surface = params.get('surface')
const surfaceApp = params.get('app')
createRoot(rootEl).render(
  <StrictMode>
    {surfaceApp && (surface === 'app' || surface === 'panel') ? (
      <MiniappSurface appId={surfaceApp} kind={surface} />
    ) : (
      <App />
    )}
  </StrictMode>
)
