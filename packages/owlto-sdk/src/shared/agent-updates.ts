import type { AgentProvider } from './agents.js'
import type { AgentConnection } from './app.js'

/** Agents in the order the update reminder lists them, like the Usage panel. */
export const AGENT_UPDATE_ORDER: AgentProvider[] = ['claude-code', 'codex', 'cursor', 'antigravity']

/** The newest release of each agent CLI that its publisher offers, as last read. */
export type AgentLatestVersions = {
  /** Agents whose source could not be read are left out. */
  versions: Partial<Record<AgentProvider, string>>
  /** When the sources were last read (ISO time), or null before the first read. */
  checkedAt: string | null
}

/** One connected agent CLI that has a newer release than the one installed. */
export type AgentUpdate = {
  provider: AgentProvider
  current: string
  latest: string
}

/**
 * The version number in a CLI's `--version` text or a release tag:
 * `2.1.316 (Claude Code)`, `codex-cli 0.98.0`, `grok 2.0.25 (abc1234)`, `1.1.10`.
 */
export function parseAgentVersion(text: string | null): string | null {
  return text?.match(/\d+(?:\.\d+)+(?:-[0-9A-Za-z][0-9A-Za-z.-]*)?/)?.[0] ?? null
}

function numericParts(version: string): number[] {
  return (version.split('-')[0] ?? '').split('.').map((part) => Number.parseInt(part, 10) || 0)
}

/**
 * Whether `latest` is a later release than `current`. Only the dotted numbers
 * count: the old Cursor CLI's builds carry a commit after the date, which has
 * no order. Those date versions (2026.x) never read as older than Grok Build's
 * 2.x, so a CLI still on Cursor's channel gets no reminder rather than a wrong one.
 */
export function isNewerVersion(current: string, latest: string): boolean {
  const a = numericParts(current)
  const b = numericParts(latest)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (b[i] ?? 0) - (a[i] ?? 0)
    if (diff !== 0) return diff > 0
  }
  return false
}

/**
 * A CLI shipped inside an app bundle (Codex inside Codex.app or ChatGPT.app)
 * updates with that app, so its own update command does not apply.
 */
export function isBundledExecutable(path: string | null): boolean {
  return Boolean(path && /\.app\/Contents\//.test(path))
}

/** The connected agents whose installed CLI is older than the publisher's latest release. */
export function availableAgentUpdates(
  connection: (provider: AgentProvider) => AgentConnection,
  latest: AgentLatestVersions
): AgentUpdate[] {
  const updates: AgentUpdate[] = []
  for (const provider of AGENT_UPDATE_ORDER) {
    const { status, version, executablePath } = connection(provider)
    const newest = latest.versions[provider]
    const current = parseAgentVersion(version)
    if (status !== 'ready' || !newest || !current || isBundledExecutable(executablePath)) continue
    if (isNewerVersion(current, newest)) updates.push({ provider, current, latest: newest })
  }
  return updates
}
