import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { z } from 'zod'
import { serverConfigPath } from './paths.js'

export const DEFAULT_PORT = 7820

/**
 * `server.json` in the data root: where the Web UI listens. Each entry is `host:port`, or
 * `tailscale:port` for this machine's Tailscale addresses, looked up at start.
 */
const configSchema = z.object({
  listen: z.array(z.string().min(1).max(200)).min(1).max(8),
  /** The Chromium for Owlto's browser; found on PATH or in Playwright's cache when left out. */
  browser: z
    .object({ executable: z.string().min(1).max(4096).nullable().default(null) })
    .default({ executable: null })
})
export type ServerConfig = z.infer<typeof configSchema>

export const defaultConfig: ServerConfig = {
  listen: [`127.0.0.1:${DEFAULT_PORT}`],
  browser: { executable: null }
}

export function readConfig(dataRoot: string): ServerConfig {
  const path = serverConfigPath(dataRoot)
  if (!existsSync(path)) return defaultConfig
  return configSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
}

export function writeConfig(dataRoot: string, config: ServerConfig): void {
  writeFileSync(
    serverConfigPath(dataRoot),
    `${JSON.stringify(configSchema.parse(config), null, 2)}\n`,
    {
      mode: 0o600
    }
  )
}
