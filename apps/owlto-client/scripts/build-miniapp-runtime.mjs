// Builds what every mini app shares into resources/miniapp-runtime/ (spike): React and the
// `@owlto/app` SDK as ES modules, plus Owlto's theme stylesheet. Apps import them by bare name
// and an import map in each app's page points at these files, so building an app reads only
// the app's own sources (esbuild cannot read inside app.asar).
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'resources', 'miniapp-runtime')
const require = createRequire(join(root, 'package.json'))

/** Modules every app must share one copy of; each becomes `<file>.js`. */
const SHARED = {
  react: 'react.js',
  'react-dom': 'react-dom.js',
  'react-dom/client': 'react-dom-client.js',
  'react/jsx-runtime': 'react-jsx-runtime.js'
}

// React ships CommonJS. An ES module re-export needs its names spelled out.
const entryFor = (name) => {
  const keys = Object.keys(require(name))
    .filter((key) => key !== 'default' && /^[A-Za-z_$][\w$]*$/.test(key))
    .sort()
  return `import M from ${JSON.stringify(require.resolve(name))}\nexport default M\nexport const { ${keys.join(', ')} } = M\n`
}

// Inside one shared bundle, a `require` of another shared module goes to that module's file
// through a small ES shim, so React is one instance across all of them.
const sharedShim = (self) => ({
  name: 'shared-shim',
  setup(builder) {
    builder.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, (args) => {
      if (args.path === self || !(args.path in SHARED)) return undefined
      if (args.namespace === 'shim') return { path: args.path, external: true }
      return { path: args.path, namespace: 'shim' }
    })
    builder.onLoad({ filter: /.*/, namespace: 'shim' }, (args) => ({
      contents: `export * from ${JSON.stringify(args.path)}\nexport { default } from ${JSON.stringify(args.path)}\n`,
      loader: 'js'
    }))
  }
})

mkdirSync(out, { recursive: true })
const common = {
  bundle: true,
  format: 'esm',
  target: 'chrome140',
  minify: true,
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning'
}
for (const [name, file] of Object.entries(SHARED)) {
  await build({
    ...common,
    stdin: { contents: entryFor(name), resolveDir: root, loader: 'js' },
    outfile: join(out, file),
    plugins: [sharedShim(name)]
  })
}
await build({
  ...common,
  entryPoints: [join(root, 'miniapp-runtime', 'sdk.ts')],
  outfile: join(out, 'owlto-app.js')
})
copyFileSync(join(root, 'miniapp-runtime', 'base.css'), join(out, 'base.css'))
console.log(`miniapp runtime → ${out}`)
