import { spawn } from 'node:child_process'
import {
  AGENT_UPDATE_ORDER,
  type AgentLatestVersions,
  parseAgentVersion
} from '../../shared/agent-updates.js'
import type { AgentProvider } from '../../shared/agents.js'
import { OwltoError } from './errors.js'
import { recordSchema, safeText } from './values.js'

/** Each source is read again after this long; the sidebar asks more often than that. */
const LATEST_TTL_MS = 6 * 60 * 60_000
/** A failed read is tried again sooner, so a moment offline does not hide updates for hours. */
const RETRY_TTL_MS = 30 * 60_000
const FETCH_TIMEOUT_MS = 15_000
/** Update commands download a new build; give a slow network room before giving up. */
const UPDATE_TIMEOUT_MS = 5 * 60_000
const MAX_BODY = 512 * 1024

type Fetch = typeof fetch

/**
 * Grok Build's stable feed (the `unified` channel), then the bucket its
 * installer falls back to. Each holds the bare version, such as `2.0.25`.
 */
const GROK_BUILD_LATEST = [
  'https://x.ai/cli/unified/latest',
  'https://storage.googleapis.com/grok-build-public-artifacts/cli/unified/latest'
]

/** Antigravity's installer names its manifests `<os>_<arch>`, with x64 as amd64. */
function antigravityPlatform(): string | null {
  const os =
    process.platform === 'darwin' ? 'darwin' : process.platform === 'linux' ? 'linux' : null
  const arch = process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'amd64' : null
  return os && arch ? `${os}_${arch}` : null
}

async function readText(fetcher: Fetch, url: string): Promise<string> {
  const response = await fetcher(url, {
    headers: { 'User-Agent': 'Owlto' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const text = await response.text()
  return text.slice(0, MAX_BODY)
}

async function jsonVersion(fetcher: Fetch, url: string): Promise<string | null> {
  const body = recordSchema.catch({}).parse(JSON.parse(await readText(fetcher, url)))
  return typeof body.version === 'string' ? parseAgentVersion(body.version) : null
}

/**
 * Where each publisher announces its newest CLI: npm's `latest` tag for Claude
 * Code and Codex, the stable feed Grok Build's (formerly Cursor's) installer
 * reads, and the manifest Antigravity's installer and self-updater read.
 */
export const latestVersionSources: Record<
  AgentProvider,
  (fetcher: Fetch) => Promise<string | null>
> = {
  'claude-code': (fetcher) =>
    jsonVersion(fetcher, 'https://registry.npmjs.org/@anthropic-ai/claude-code/latest'),
  codex: (fetcher) => jsonVersion(fetcher, 'https://registry.npmjs.org/@openai/codex/latest'),
  cursor: async (fetcher) => {
    for (const url of GROK_BUILD_LATEST) {
      try {
        const version = parseAgentVersion(
          (await readText(fetcher, url)).trim().split('\n')[0] ?? ''
        )
        if (version) return version
      } catch {
        /* Try the mirror. */
      }
    }
    return null
  },
  antigravity: async (fetcher) => {
    const platform = antigravityPlatform()
    if (!platform) return null
    return jsonVersion(
      fetcher,
      `https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/${platform}.json`
    )
  }
}

/**
 * Reads the newest release of every supported agent CLI, keeping the answer
 * for hours; `refresh` reads again. One read runs at a time.
 */
export class AgentVersionChecker {
  private latestValue: AgentLatestVersions = { versions: {}, checkedAt: null }
  private readAt = 0
  private ttl = 0
  private pending: Promise<AgentLatestVersions> | null = null
  constructor(
    private readonly fetcher: Fetch = fetch,
    private readonly sources = latestVersionSources,
    private readonly now: () => number = Date.now
  ) {}
  latest(refresh: boolean): Promise<AgentLatestVersions> {
    if (this.pending) return this.pending
    if (!refresh && this.readAt && this.now() - this.readAt < this.ttl)
      return Promise.resolve(this.latestValue)
    this.pending = this.read().finally(() => {
      this.pending = null
    })
    return this.pending
  }
  private async read(): Promise<AgentLatestVersions> {
    const results = await Promise.all(
      AGENT_UPDATE_ORDER.map(async (provider) => {
        try {
          return [provider, await this.sources[provider](this.fetcher)] as const
        } catch {
          return [provider, null] as const
        }
      })
    )
    const versions: Partial<Record<AgentProvider, string>> = {}
    let failed = false
    for (const [provider, version] of results) {
      // A source that fails keeps its last answer rather than hiding a known update.
      const known = version ?? this.latestValue.versions[provider]
      if (version === null) failed = true
      if (known) versions[provider] = known
    }
    this.readAt = this.now()
    this.ttl = failed ? RETRY_TTL_MS : LATEST_TTL_MS
    this.latestValue = { versions, checkedAt: new Date(this.readAt).toISOString() }
    return this.latestValue
  }
}

/** The last few lines a failed update printed, for the error the user sees. */
function tail(text: string): string {
  return safeText(text.trim().split('\n').slice(-4).join('\n')).slice(0, 600)
}

/**
 * Runs the CLI's own `update` command (`claude update`, `codex update`,
 * `agent update`, `agy update`), which knows how it was installed. Stdin is
 * closed, so a CLI that would ask a question fails instead of waiting.
 */
export function runAgentUpdate(executable: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['update'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })
    let output = ''
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString('utf8')).slice(-8192)
    }
    // spawn's own `timeout` keeps its timer when the executable never starts.
    const timer = setTimeout(() => child.kill('SIGTERM'), UPDATE_TIMEOUT_MS)
    const settle = (error: OwltoError | null) => {
      clearTimeout(timer)
      if (error) reject(error)
      else resolve()
    }
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    child.on('error', (error) => settle(new OwltoError('agent_update_failed', tail(error.message))))
    child.on('close', (code) =>
      settle(code === 0 ? null : new OwltoError('agent_update_failed', tail(output)))
    )
  })
}
