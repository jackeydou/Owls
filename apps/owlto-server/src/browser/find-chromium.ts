import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

const NAMES = ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable', 'chrome']

/** Chromium that Playwright downloaded: `~/.cache/ms-playwright/chromium-<rev>/chrome-linux*\/chrome`. */
function playwrightChromium(): string | null {
  const cache = join(homedir(), '.cache', 'ms-playwright')
  if (!existsSync(cache)) return null
  const builds = readdirSync(cache)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
  for (const build of builds) {
    for (const folder of ['chrome-linux64', 'chrome-linux']) {
      const path = join(cache, build, folder, 'chrome')
      if (existsSync(path)) return path
    }
  }
  return null
}

/**
 * The Chromium the server's browser runs: the one set in `server.json`, else one on PATH,
 * else Playwright's download (`owlto browser install`).
 */
export function findChromium(configured: string | null): string | null {
  if (configured) return existsSync(configured) ? configured : null
  for (const folder of (process.env.PATH ?? '').split(delimiter)) {
    for (const name of NAMES) {
      const path = join(folder, name)
      if (folder && existsSync(path)) return path
    }
  }
  return playwrightChromium()
}
