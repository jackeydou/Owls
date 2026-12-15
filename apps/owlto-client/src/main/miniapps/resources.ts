import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { MiniappResources } from '@owlto/sdk/core/miniapps/service.js'
import { app } from 'electron'

/** Where the esbuild binary is: an extra resource when packaged, the dev dependency otherwise. */
export function esbuildBinary(): string {
  if (app.isPackaged) return join(process.resourcesPath, 'esbuild', 'esbuild')
  const require = createRequire(__filename)
  const esbuildDir = dirname(require.resolve('esbuild/package.json'))
  const binary = `@esbuild/${process.platform}-${process.arch}/bin/esbuild`
  return require.resolve(binary, { paths: [esbuildDir] })
}

/**
 * A folder under `resources/`. Packaged builds unpack `resources/**` beside app.asar, and the
 * real files there are what `cpSync` and outside agents (reading the skill) can use.
 */
export function miniappResource(name: string): string {
  const resources = app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources')
    : join(app.getAppPath(), 'resources')
  return join(resources, name)
}

/** The packaged or dev-tree mini app files the Electron app hands to `MiniappService`. */
export const electronMiniappResources: MiniappResources = {
  esbuild: esbuildBinary,
  resource: miniappResource
}
