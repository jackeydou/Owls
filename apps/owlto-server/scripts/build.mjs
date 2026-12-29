// Bundles the daemon and CLI into dist/owlto.mjs. @owlto/sdk is TypeScript source, so it is
// bundled in; every npm package stays external and loads from this package's node_modules.
import { cpSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sdk = resolve(root, '../../packages/owlto-sdk')
const dist = join(root, 'dist')
const { version } = JSON.parse(readFileSync(resolve(root, '../owlto-client/package.json'), 'utf8'))

const packages = resolve(root, '../../packages')
const sdkSource = {
  name: 'owlto-sdk-source',
  setup(context) {
    context.onResolve({ filter: /^@owlto\/sdk\// }, (args) => ({
      path: join(sdk, 'src', args.path.slice('@owlto/sdk/'.length).replace(/\.js$/, '.ts'))
    }))
    // The workflow packages are TypeScript source too.
    context.onResolve({ filter: /^@owlto\/workflows(-sdk)?$/ }, (args) => ({
      path: join(packages, args.path.slice(1).replace('/', '-'), 'src/index.ts')
    }))
  }
}

rmSync(join(dist, 'owlto.mjs'), { force: true })
rmSync(join(dist, 'migrations'), { recursive: true, force: true })
const options = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  plugins: [sdkSource],
  sourcemap: 'linked',
  logLevel: 'warning',
  define: {
    __OWLTO_SERVER_VERSION__: JSON.stringify(version),
    // No analytics in server builds.
    __OWLTO_POSTHOG_KEY__: JSON.stringify(''),
    __OWLTO_POSTHOG_HOST__: JSON.stringify('')
  },
  banner: {
    // Bundled CommonJS-era code may still reach for these.
    js: "import { createRequire as __owltoRequire } from 'node:module'; import { fileURLToPath as __owltoPath } from 'node:url'; const require = __owltoRequire(import.meta.url); const __filename = __owltoPath(import.meta.url);"
  }
}
await build({
  ...options,
  entryPoints: [join(root, 'src/owlto.ts')],
  outfile: join(dist, 'owlto.mjs')
})
// Worker browser scripts run in their own process (see core/browser/runner.ts).
await build({
  ...options,
  entryPoints: [join(sdk, 'src/core/browser/host.ts')],
  outfile: join(dist, 'browser-host.mjs')
})
// Each workflow run starts a worker thread from this file.
await build({
  ...options,
  entryPoints: [join(packages, 'owlto-workflows/src/runner/worker.ts')],
  outfile: join(dist, 'workflow-runner.mjs')
})
await build({
  ...options,
  entryPoints: [join(root, 'src/testing.ts')],
  outfile: join(dist, 'testing.mjs'),
  sourcemap: false
})
cpSync(join(sdk, 'migrations'), join(dist, 'migrations'), { recursive: true })
console.log(`Built dist/owlto.mjs (Owlto ${version}).`)
