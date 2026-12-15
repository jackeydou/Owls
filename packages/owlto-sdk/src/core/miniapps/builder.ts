import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MiniappAppearance, MiniappBuild } from '../../shared/miniapps.js'

/**
 * Building a mini app (spike): esbuild bundles the app's `src/main.tsx` into
 * `.owlto/build/`, leaving React and `@owlto/app` to the page's import map, which points at
 * the shared runtime (`scripts/build-miniapp-runtime.mjs`).
 *
 * esbuild runs as its CLI binary through `execFile`. Its npm API spawns the binary from a
 * path inside `app.asar`, which the OS cannot execute, so packaged builds carry the binary as
 * an extra resource instead (`electron-builder-config.cjs`).
 */

/** The bare names each app's page maps to the shared runtime, sorted for a stable page. */
const IMPORT_MAP: Readonly<Record<string, string>> = {
  '@owlto/app': '/__owlto/owlto-app.js',
  react: '/__owlto/react.js',
  'react-dom': '/__owlto/react-dom.js',
  'react-dom/client': '/__owlto/react-dom-client.js',
  'react/jsx-runtime': '/__owlto/react-jsx-runtime.js'
}

const page = (hasCss: boolean) =>
  [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    `<script type="importmap">${JSON.stringify({ imports: IMPORT_MAP })}</script>`,
    '<link rel="stylesheet" href="/__owlto/base.css">',
    hasCss ? '<link rel="stylesheet" href="bundle.css">' : '',
    '</head>',
    '<body>',
    '<div id="root"></div>',
    '<script type="module" src="bundle.js"></script>',
    '</body>',
    '</html>',
    ''
  ]
    .filter(Boolean)
    .join('\n')

/**
 * Marks a built page with Owlto's theme and language as it is served, so the app's first paint
 * already uses them and `base.css` picks the matching colors. Later changes reach the app as
 * events. Pages that do not start the way `page` writes them are served as they are.
 */
export function withMiniappAppearance(html: Buffer, appearance: MiniappAppearance): Buffer {
  const text = html.toString('utf8')
  const tag = '<html>'
  const at = text.indexOf(tag)
  if (at < 0) return html
  const marked = `<html lang="${appearance.locale}" data-theme="${appearance.theme}">`
  return Buffer.from(text.slice(0, at) + marked + text.slice(at + tag.length), 'utf8')
}

const run = (binary: string, args: string[], cwd: string) =>
  new Promise<{ ok: boolean; log: string }>((resolve) => {
    execFile(
      binary,
      args,
      { cwd, timeout: 60_000, maxBuffer: 4 * 1024 * 1024 },
      (error, _out, err) =>
        resolve({ ok: !error, log: (err || (error ? error.message : '')).trim() })
    )
  })

/** Small assets an app imports, inlined into its bundle: the page serves only the build. */
export const INLINE_ASSETS = ['.gif', '.jpeg', '.jpg', '.png', '.svg', '.webp', '.woff', '.woff2']

/**
 * esbuild's arguments for an app, run in its folder, writing to `outfile`. Shared with the
 * skill's check script, so an agent outside Owlto builds exactly the way Owlto does.
 */
export function miniappBuildArgs(outfile: string): string[] {
  return [
    'src/main.tsx',
    '--bundle',
    '--format=esm',
    '--target=chrome140',
    '--jsx=automatic',
    '--loader:.module.css=local-css',
    ...INLINE_ASSETS.map((extension) => `--loader:${extension}=dataurl`),
    ...Object.keys(IMPORT_MAP).map((name) => `--external:${name}`),
    `--outfile=${outfile}`,
    '--log-level=warning',
    '--color=false'
  ]
}

export async function buildMiniapp(input: {
  appId: string
  appDir: string
  binary: string
}): Promise<MiniappBuild> {
  const started = performance.now()
  const outDir = join(input.appDir, '.owlto', 'build')
  await rm(outDir, { recursive: true, force: true })
  await mkdir(outDir, { recursive: true })
  const { ok, log } = await run(
    input.binary,
    miniappBuildArgs('.owlto/build/bundle.js'),
    input.appDir
  )
  if (ok) await writeFile(join(outDir, 'index.html'), page(existsSync(join(outDir, 'bundle.css'))))
  return {
    appId: input.appId,
    ok,
    durationMs: Math.round(performance.now() - started),
    log
  }
}
