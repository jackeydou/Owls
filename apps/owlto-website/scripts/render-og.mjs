// Render the social preview with Google Chrome. Run after
// changing the hero copy or the brand: `pnpm --filter owlto-website og`.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import en from '../src/content/en.mjs'
import { hero } from '../src/page.mjs'
import { LOCALE } from '../src/site.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
if (!existsSync(CHROME)) {
  console.error(`Google Chrome not found at ${CHROME}`)
  process.exit(1)
}

// Render the same artwork, type, and colors as the home page, without motion or controls.
const html = `<!doctype html>
<html lang="en" data-theme="light">
<meta charset="utf-8">
<link rel="stylesheet" href="assets/styles.css">
<style>
  .hero { width: 1200px; height: 630px; padding: 0; }
  .hero-title { font-size: 108px; }
  .hero-copy > :not(h1), .flock-hint, .flip-b { display: none; }
  .flock { width: 1030px; margin-top: 46px; }
  .sun, .flight { width: 11%; top: 36%; }
  .flip-a, .owl-eye { animation: none; }
</style>
<body>
${hero({ t: en, locale: LOCALE })}
</body>
</html>`
const scratch = mkdtempSync(path.join(tmpdir(), 'owlto-og-'))
function render(name, markup, width, height) {
  const source = path.join(scratch, `${name}.html`)
  const target = path.join(here, `../public/assets/${name}.png`)
  writeFileSync(source, markup)
  execFileSync(
    CHROME,
    [
      '--headless',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      `--window-size=${width},${height}`,
      '--virtual-time-budget=1500',
      `--screenshot=${target}`,
      pathToFileURL(source).href
    ],
    { stdio: 'ignore' }
  )
  console.log(`Wrote ${path.relative(process.cwd(), target)}`)
}

try {
  const assets = path.join(scratch, 'assets')
  cpSync(
    path.join(here, '../../owlto-client/resources/hand-drawn'),
    path.join(assets, 'hand-drawn'),
    { recursive: true }
  )
  for (const name of ['styles.css', 'art', 'owls']) {
    cpSync(path.join(here, '../public/assets', name), path.join(assets, name), { recursive: true })
  }
  render('og', html, 1200, 630)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
