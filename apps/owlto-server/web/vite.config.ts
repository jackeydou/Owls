import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const client = resolve(here, '../../owlto-client')
const renderer = resolve(client, 'src/renderer')
const version = JSON.parse(readFileSync(resolve(client, 'package.json'), 'utf8')).version

/**
 * Builds the Electron renderer for the browser. The page is the renderer's own
 * index.html with the server's entry, which installs a WebSocket `window.owlto` first.
 * The root stays at the renderer so Tailwind scans the same sources as the Mac app.
 */
function webEntry(): Plugin {
  return {
    name: 'owlto-web-entry',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) =>
        html
          .replace('/src/main.tsx', resolve(here, 'main.ts'))
          // The server sends its own CSP header, fitted to http:// and ws://.
          .replace(/\s*<!-- https:\/\/developer.mozilla.org[^>]*-->/, '')
          .replace(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/, '')
          .replace(/<link rel="icon"[^>]*>/, '')
    }
  }
}

export default defineConfig({
  root: renderer,
  base: '/',
  define: {
    __OWLTO_BUILD_MODE__: JSON.stringify('release'),
    __OWLTO_DEV__: JSON.stringify(false),
    __OWLTO_ANALYTICS__: JSON.stringify(false),
    __OWLTO_REMOTE_ROUTER__: JSON.stringify(true),
    __OWLTO_SERVER_VERSION__: JSON.stringify(version)
  },
  resolve: {
    alias: {
      '@renderer': resolve(renderer, 'src'),
      '@owlto/sdk': resolve(here, '../../../packages/owlto-sdk/src')
    }
  },
  plugins: [webEntry(), tailwindcss(), react()],
  build: {
    outDir: resolve(here, '../dist/web'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 8000
  }
})
