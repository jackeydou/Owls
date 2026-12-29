import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import reactScan from '@react-scan/vite-plugin-react-scan'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

function resolveBuildMode(command: string): 'debug' | 'release' {
  if (process.env.OWLTO_BUILD_MODE === 'debug' || process.env.OWLTO_BUILD_MODE === 'release') {
    return process.env.OWLTO_BUILD_MODE
  }

  return command === 'serve' ? 'debug' : 'release'
}

/**
 * Remote Router (Settings → Devices, the device picker, the LAN listener and the relay) ships in
 * debug builds, `pnpm dev` and beta releases; stable releases leave it off until it graduates.
 * The channel comes from the version the release PR sets in package.json (`-beta.N` = beta), so
 * a build decides this once at build time. Stable builds still run it for Macs on the beta
 * channel (`remoteRouterAvailable` in src/shared/updates.ts).
 */
function resolveRemoteRouter(buildMode: 'debug' | 'release'): boolean {
  if (buildMode === 'debug') return true
  const { version } = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
    version: string
  }
  return version.includes('-beta.')
}

/** The platform-free core is TypeScript source in the workspace; every bundle compiles it in. */
const sdkAlias = { '@owlto/sdk': resolve('../../packages/owlto-sdk/src') }

const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com'

/**
 * The PostHog project compiled into this build. Only a release build whose environment
 * has `OWLTO_POSTHOG_KEY` (the Release macOS workflow, from a repository secret) gets one;
 * every other build compiles in an empty key and never starts analytics. This is a
 * build-time input like `OWLTO_BUILD_MODE`, not a runtime setting: the app never reads it.
 */
function resolvePostHog(buildMode: 'debug' | 'release'): { key: string; host: string } {
  const key = buildMode === 'release' ? (process.env.OWLTO_POSTHOG_KEY ?? '').trim() : ''
  const host = (process.env.OWLTO_POSTHOG_HOST ?? '').trim() || DEFAULT_POSTHOG_HOST
  if (key && !/^phc_[A-Za-z0-9]+$/.test(key))
    throw new Error('OWLTO_POSTHOG_KEY must be a PostHog project API key (phc_...).')
  if (key && !/^https:\/\/[^/\s]+\/?$/.test(host))
    throw new Error('OWLTO_POSTHOG_HOST must be an https origin, such as https://us.i.posthog.com.')
  return { key, host: key ? host : '' }
}

export default defineConfig(({ command, mode }) => {
  const buildMode = resolveBuildMode(command)
  const enableReactScan = command === 'serve' && mode === 'react-scan'
  const posthog = resolvePostHog(command === 'serve' ? 'debug' : buildMode)
  const define = {
    __OWLTO_BUILD_MODE__: JSON.stringify(buildMode),
    __OWLTO_DEV__: JSON.stringify(command === 'serve'),
    __OWLTO_ANALYTICS__: JSON.stringify(Boolean(posthog.key)),
    __OWLTO_REMOTE_ROUTER__: JSON.stringify(resolveRemoteRouter(buildMode))
  }

  return {
    main: {
      define: {
        ...define,
        __OWLTO_POSTHOG_KEY__: JSON.stringify(posthog.key),
        __OWLTO_POSTHOG_HOST__: JSON.stringify(posthog.host)
      },
      resolve: {
        conditions: ['import', 'node'],
        alias: sdkAlias
      },
      build: {
        rollupOptions: {
          preserveEntrySignatures: 'strict',
          input: {
            index: resolve('src/main/app/desktop.ts'),
            'app/runtime': resolve('src/main/app/runtime.ts'),
            'app/ipc': resolve('src/main/app/ipc.ts'),
            // The browser host runs in its own utility process (see browser/runner.ts).
            'browser/host': resolve('../../packages/owlto-sdk/src/core/browser/host.ts'),
            // So does the simulator host, which loads serve-sim's native addon (simulator/host-client.ts).
            'simulator/host': resolve('src/main/simulator/host.ts'),
            // Each workflow run starts a worker thread from this file (@owlto/workflows).
            'workflows/runner': resolve('../../packages/owlto-workflows/src/runner/worker.ts')
          }
        },
        externalizeDeps: {
          exclude: [
            '@anthropic-ai/claude-agent-sdk',
            '@earendil-works/pi-agent-core',
            '@earendil-works/pi-ai',
            'drizzle-orm'
          ]
        }
      }
    },
    preload: {
      define,
      resolve: { alias: sdkAlias },
      build: {
        rollupOptions: {
          input: {
            index: resolve('src/preload/owlto.ts')
          }
        }
      }
    },
    renderer: {
      define,
      resolve: {
        alias: {
          '@renderer': resolve('src/renderer/src'),
          ...sdkAlias
        }
      },
      plugins: [
        ...(enableReactScan
          ? [
              reactScan({
                enable: true,
                scanOptions: {
                  enabled: true,
                  showToolbar: true
                }
              })
            ]
          : []),
        tailwindcss(),
        react()
      ]
    }
  }
})
