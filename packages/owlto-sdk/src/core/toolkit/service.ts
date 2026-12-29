import { randomUUID } from 'node:crypto'
import { accessSync, constants, existsSync, realpathSync, statSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { z } from 'zod'
import { type AgentProvider, providerSchema } from '../../shared/agents.js'
import type { AppSettings } from '../../shared/app.js'
import {
  type McpServerSpec,
  mcpNameSchema,
  mcpServerSpecSchema,
  RESERVED_MCP_NAMES,
  type ToolkitAgents,
  type ToolkitImportMcpJson,
  type ToolkitItem,
  type ToolkitSaveMcp,
  type ToolkitSetAgents,
  type ToolkitSettings,
  type ToolkitTestMcp,
  type ToolkitTestResult,
  toolkitTargets
} from '../../shared/toolkit.js'
import { OwltoError } from '../app/errors.js'
import type { SecretCipher } from '../router/credentials.js'
import { copySkill, readSkillInfo, skillFiles, syncOwnedSkills } from './skills.js'

/** An MCP server with its secrets filled in, as one agent is started with it. */
export type ResolvedMcp =
  | { name: string; type: 'stdio'; command: string; args: string[]; env: Record<string, string> }
  | { name: string; type: 'http'; url: string; headers: Record<string, string> }

/** What one coding agent's worker is started with. */
export type AgentToolkit = {
  mcp: ResolvedMcp[]
  /** A plugin folder (`.claude-plugin/plugin.json` + `skills/`), or null with no skills. */
  plugin: string | null
  /** The folder holding one folder per skill, inside `plugin`. */
  skillsRoot: string | null
}
export const EMPTY_TOOLKIT: AgentToolkit = { mcp: [], plugin: null, skillsRoot: null }

export type ToolkitSettingsStore = {
  settings(): AppSettings
  saveSettings(settings: AppSettings): AppSettings
}
/** The encrypted credential rows; `RouterStore` in the app. */
export type ToolkitSecretStore = {
  credential(id: string): { type: string; secret: string } | null
  saveCredential(id: string, type: string, secret: string): void
}
/** A skill Owlto ships itself, given to every agent while the feature that owns it is on. */
export type BuiltinSkill = { name: string; files: Readonly<Record<string, string>> }

export type ToolkitPaths = {
  /** Owlto's own copy of every skill the user added, one folder per name. */
  library: string
  /** The built-in skills written out, one folder per name; rewritten on every rebuild. */
  builtins: string
  /** One generated plugin folder per coding agent. */
  kits: string
  /** The user's home folder. */
  home: () => string
}

/**
 * The user-level skills folders of the agents Owlto drives over ACP, which take no plugin
 * folder on the command line. Owlto keeps marked copies there, only for connected agents.
 * Grok Build reads `~/.grok/skills`; Antigravity's CLI reads `~/.gemini/config/skills`.
 */
const HOME_SKILLS: Partial<Record<AgentProvider, string[]>> = {
  cursor: ['.grok', 'skills'],
  antigravity: ['.gemini', 'config', 'skills']
}
/** Agents started with the generated plugin folder. */
const KIT_AGENTS: readonly AgentProvider[] = ['claude-code', 'codex']

const SECRETS_ID = 'toolkit-mcp'
const SECRETS_TYPE = 'mcp_secrets'
const secretsSchema = z.record(z.string(), z.record(z.string(), z.string()))
type Secrets = z.infer<typeof secretsSchema>

const TEST_TIMEOUT_MS = 20_000

/** `command` as a full path from `PATH`, because ACP agents start servers by absolute path. */
export function resolveCommand(command: string, path = process.env.PATH ?? ''): string {
  if (isAbsolute(command) || command.includes('/')) return command
  for (const dir of path.split(delimiter)) {
    if (!dir) continue
    const candidate = join(dir, command)
    try {
      accessSync(candidate, constants.X_OK)
      if (statSync(candidate).isFile()) return candidate
    } catch {}
  }
  return command
}

/** Servers from pasted JSON: `{ "mcpServers": { name: … } }`, or the map itself. */
export function parseMcpJson(json: string): Array<{
  name: string
  server: McpServerSpec
  secrets: Record<string, string>
}> {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    throw new OwltoError('toolkit_json_invalid', 'This is not valid JSON.')
  }
  const root = z.record(z.string(), z.unknown()).safeParse(value)
  if (!root.success) throw new OwltoError('toolkit_json_invalid', 'Expected a JSON object.')
  const map = z
    .record(z.string(), z.unknown())
    .safeParse(root.data.mcpServers ?? root.data.servers ?? root.data)
  if (!map.success) throw new OwltoError('toolkit_json_invalid', 'Expected an mcpServers object.')
  const strings = z.record(z.string(), z.string()).catch({})
  const entry = z.object({
    command: z.string().optional(),
    args: z.array(z.string()).catch([]).default([]),
    env: strings.default({}),
    url: z.string().optional(),
    serverUrl: z.string().optional(),
    httpUrl: z.string().optional(),
    headers: strings.default({})
  })
  const servers: Array<{ name: string; server: McpServerSpec; secrets: Record<string, string> }> =
    []
  for (const [name, raw] of Object.entries(map.data).sort(([a], [b]) => a.localeCompare(b))) {
    const parsed = entry.safeParse(raw)
    if (!parsed.success || !mcpNameSchema.safeParse(name).success) continue
    const e = parsed.data
    const url = e.url ?? e.serverUrl ?? e.httpUrl
    const server = mcpServerSpecSchema.safeParse(
      e.command
        ? { type: 'stdio', command: e.command, args: e.args, env: Object.keys(e.env) }
        : { type: 'http', url, headers: Object.keys(e.headers) }
    )
    if (!server.success) continue
    servers.push({ name, server: server.data, secrets: e.command ? e.env : e.headers })
  }
  if (!servers.length)
    throw new OwltoError('toolkit_json_invalid', 'No MCP server in this JSON could be read.')
  return servers
}

/**
 * The Skills & MCP the user added and which coding agents get each. Skills are copied into
 * Owlto's data folder when added; each agent gets a generated plugin folder holding only its
 * skills. MCP secrets (environment variables and headers) are stored encrypted and filled in
 * only when a worker starts.
 */
export class Toolkit {
  private building: Promise<void> = Promise.resolve()

  constructor(
    private readonly store: ToolkitSettingsStore,
    private readonly secretStore: ToolkitSecretStore,
    private readonly cipher: SecretCipher,
    private readonly paths: ToolkitPaths,
    /** The built-in skills to give now, by the settings; read on every rebuild. */
    private readonly builtinSkills: () => readonly BuiltinSkill[] = () => [],
    /** Names user skills cannot take, because a built-in skill uses them. */
    private readonly reservedSkillNames: readonly string[] = []
  ) {}

  settings(): ToolkitSettings {
    return this.store.settings().toolkit
  }

  skillFolder(id: string): string {
    const skill = this.settings().skills.find((s) => s.id === id)
    if (!skill) throw new OwltoError('invalid_request', 'This skill was removed.')
    return join(this.paths.library, skill.name)
  }

  async addSkill(folder: string): Promise<AppSettings> {
    const source = realpathSync(folder)
    if (!statSync(source).isDirectory())
      throw new OwltoError('toolkit_skill_invalid', 'Choose a folder.')
    const info = readSkillInfo(source)
    if (this.reservedSkillNames.includes(info.name))
      throw new OwltoError('toolkit_name_taken', `Owlto uses the skill name ${info.name} itself.`)
    if (this.settings().skills.some((s) => s.name === info.name))
      throw new OwltoError('toolkit_name_taken', `A skill named ${info.name} is already added.`)
    await copySkill(source, join(this.paths.library, info.name), skillFiles(source))
    return this.save((toolkit) => ({
      ...toolkit,
      skills: [...toolkit.skills, { id: randomUUID(), ...info, agents: 'all' }]
    }))
  }

  async saveMcp(input: ToolkitSaveMcp): Promise<AppSettings> {
    const toolkit = this.settings()
    const id = input.id ?? randomUUID()
    if (input.id && !toolkit.mcp.some((m) => m.id === input.id))
      throw new OwltoError('invalid_request', 'This MCP server was removed.')
    this.checkName(toolkit, input.name, id)
    await this.saveSecrets(id, input.server, input.secrets)
    const item = { id, name: input.name, server: input.server, agents: input.agents }
    return this.save((t) => ({
      ...t,
      mcp: input.id ? t.mcp.map((m) => (m.id === id ? item : m)) : [...t.mcp, item]
    }))
  }

  /** Adds every readable server in the JSON; a name already in use is left out. */
  async importMcpJson(input: ToolkitImportMcpJson): Promise<AppSettings> {
    const toolkit = this.settings()
    const taken = new Set([...RESERVED_MCP_NAMES, ...toolkit.mcp.map((m) => m.name)])
    const fresh = parseMcpJson(input.json).filter((s) => !taken.has(s.name))
    if (!fresh.length)
      throw new OwltoError('toolkit_name_taken', 'These MCP servers are already added.')
    const items: ToolkitSettings['mcp'] = []
    for (const server of fresh) {
      const id = randomUUID()
      await this.saveSecrets(id, server.server, server.secrets)
      items.push({ id, name: server.name, server: server.server, agents: input.agents })
    }
    return this.save((t) => ({ ...t, mcp: [...t.mcp, ...items] }))
  }

  setAgents(input: ToolkitSetAgents): Promise<AppSettings> {
    const list = input.kind === 'skill' ? this.settings().skills : this.settings().mcp
    if (!list.some((item) => item.id === input.id))
      throw new OwltoError('invalid_request', 'This item was removed.')
    const set = <T extends { id: string; agents: ToolkitAgents }>(items: T[]) =>
      items.map((item) => (item.id === input.id ? { ...item, agents: input.agents } : item))
    return this.save((t) =>
      input.kind === 'skill' ? { ...t, skills: set(t.skills) } : { ...t, mcp: set(t.mcp) }
    )
  }

  async remove(input: ToolkitItem): Promise<AppSettings> {
    if (input.kind === 'skill') {
      const skill = this.settings().skills.find((s) => s.id === input.id)
      if (!skill) return this.store.settings()
      const saved = await this.save((t) => ({
        ...t,
        skills: t.skills.filter((s) => s.id !== input.id)
      }))
      await rm(join(this.paths.library, skill.name), { recursive: true, force: true })
      return saved
    }
    const saved = await this.save((t) => ({ ...t, mcp: t.mcp.filter((m) => m.id !== input.id) }))
    const secrets = await this.secrets()
    if (secrets[input.id]) {
      delete secrets[input.id]
      await this.writeSecrets(secrets)
    }
    return saved
  }

  /** What a worker on `provider` starts with. Never throws: a server whose secrets fail is left out. */
  async forAgent(provider: AgentProvider): Promise<AgentToolkit> {
    const toolkit = this.settings()
    const servers = toolkit.mcp
      .filter((m) => toolkitTargets(m.agents, provider))
      .sort((a, b) => a.name.localeCompare(b.name))
    let secrets: Secrets = {}
    if (servers.some((m) => (m.server.type === 'stdio' ? m.server.env : m.server.headers).length))
      secrets = await this.secrets().catch(() => ({}))
    const mcp: ResolvedMcp[] = []
    for (const m of servers) {
      const values = pick(
        m.server.type === 'stdio' ? m.server.env : m.server.headers,
        secrets[m.id]
      )
      if (!values) continue
      mcp.push(
        m.server.type === 'stdio'
          ? {
              name: m.name,
              type: 'stdio',
              command: m.server.command,
              args: m.server.args,
              env: values
            }
          : { name: m.name, type: 'http', url: m.server.url, headers: values }
      )
    }
    await this.building
    const kit = join(this.paths.kits, provider)
    // The kit holds exactly this agent's skills, the user's and the built-in ones.
    const hasSkills = KIT_AGENTS.includes(provider) && existsSync(join(kit, 'skills'))
    return {
      mcp,
      plugin: hasSkills ? kit : null,
      skillsRoot: hasSkills ? join(kit, 'skills') : null
    }
  }

  /** Starts the server once and counts its tools. */
  async testMcp(input: ToolkitTestMcp): Promise<ToolkitTestResult> {
    let stored: Record<string, string> = {}
    if (input.id) stored = (await this.secrets())[input.id] ?? {}
    const names = input.server.type === 'stdio' ? input.server.env : input.server.headers
    const values: Record<string, string> = {}
    for (const name of names) {
      const value = input.secrets[name] ?? stored[name]
      if (value === undefined) return { ok: false, message: `Enter a value for ${name}.` }
      values[name] = value
    }
    const client = new Client({ name: 'owlto', version: '1.0.0' })
    const transport =
      input.server.type === 'stdio'
        ? new StdioClientTransport({
            command: input.server.command,
            args: input.server.args,
            env: { ...stringEnv(process.env), ...values },
            stderr: 'ignore'
          })
        : new StreamableHTTPClientTransport(new URL(input.server.url), {
            requestInit: { headers: values }
          })
    let timer: ReturnType<typeof setTimeout> | null = null
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('The server did not answer in time.')),
          TEST_TIMEOUT_MS
        )
      })
      await Promise.race([client.connect(transport), timeout])
      const { tools } = await Promise.race([client.listTools(), timeout])
      return { ok: true, tools: tools.length }
    } catch (error) {
      return { ok: false, message: (error instanceof Error ? error.message : '').slice(0, 300) }
    } finally {
      if (timer) clearTimeout(timer)
      await client.close().catch(() => {})
    }
  }

  /** Regenerates every agent's skills from the settings; runs one at a time. */
  rebuild(): Promise<void> {
    const next = this.building
      .then(() => this.build())
      .catch((error: unknown) => {
        console.warn(
          '[toolkit] could not prepare skills:',
          error instanceof Error ? error.message : error
        )
      })
    this.building = next
    return next
  }

  private async build(): Promise<void> {
    const settings = this.store.settings()
    const { skills } = settings.toolkit
    const builtins = await this.writeBuiltins()
    for (const provider of providerSchema.options) {
      const wanted = new Map(
        skills
          .filter((s) => toolkitTargets(s.agents, provider) && !builtins.has(s.name))
          .map((s) => [s.name, join(this.paths.library, s.name)] as const)
          .filter(([, folder]) => existsSync(folder))
      )
      for (const [name, folder] of builtins) wanted.set(name, folder)
      if (KIT_AGENTS.includes(provider)) await this.writeKit(provider, wanted)
      const home = HOME_SKILLS[provider]
      if (!home) continue
      const parent = join(this.paths.home(), ...home)
      // An agent never connected here keeps its folder untouched; one that was gets cleaned.
      const connected = settings.connectedAgents.includes(provider)
      if (!connected && !existsSync(parent)) continue
      await syncOwnedSkills(parent, connected ? wanted : new Map())
    }
  }

  /** Writes the built-in skills to give now; each agent gets all of them. */
  private async writeBuiltins(): Promise<Map<string, string>> {
    await rm(this.paths.builtins, { recursive: true, force: true })
    const written = new Map<string, string>()
    const skills = [...this.builtinSkills()].sort((a, b) => a.name.localeCompare(b.name))
    for (const skill of skills) {
      const folder = join(this.paths.builtins, skill.name)
      for (const [file, text] of Object.entries(skill.files).sort(([a], [b]) =>
        a.localeCompare(b)
      )) {
        await mkdir(dirname(join(folder, file)), { recursive: true })
        await writeFile(join(folder, file), text)
      }
      written.set(skill.name, folder)
    }
    return written
  }

  private async writeKit(provider: AgentProvider, wanted: ReadonlyMap<string, string>) {
    const kit = join(this.paths.kits, provider)
    await rm(kit, { recursive: true, force: true })
    if (!wanted.size) return
    await mkdir(join(kit, '.claude-plugin'), { recursive: true })
    await writeFile(
      join(kit, '.claude-plugin', 'plugin.json'),
      `${JSON.stringify({ name: 'owlto', description: 'Skills added in Owlto settings.' }, null, 2)}\n`
    )
    for (const [name, folder] of [...wanted].sort(([a], [b]) => a.localeCompare(b)))
      await copySkill(folder, join(kit, 'skills', name))
  }

  private async save(change: (toolkit: ToolkitSettings) => ToolkitSettings): Promise<AppSettings> {
    const settings = this.store.settings()
    const saved = this.store.saveSettings({ ...settings, toolkit: change(settings.toolkit) })
    await this.rebuild()
    return saved
  }

  private checkName(toolkit: ToolkitSettings, name: string, id: string) {
    if (
      RESERVED_MCP_NAMES.includes(name) ||
      toolkit.mcp.some((m) => m.name === name && m.id !== id)
    )
      throw new OwltoError('toolkit_name_taken', `An MCP server named ${name} already exists.`)
  }

  private async saveSecrets(
    id: string,
    server: McpServerSpec,
    given: Record<string, string | null>
  ): Promise<void> {
    const names = server.type === 'stdio' ? server.env : server.headers
    // A server without secrets never needs the keychain, unless it had some before.
    if (!names.length && !this.secretStore.credential(SECRETS_ID)) return
    const secrets = await this.secrets()
    if (!names.length && !secrets[id]) return
    const previous = secrets[id] ?? {}
    const values: Record<string, string> = {}
    for (const name of names) {
      const value = given[name] ?? previous[name]
      if (value === undefined)
        throw new OwltoError('toolkit_secret_missing', `Enter a value for ${name}.`)
      values[name] = value
    }
    if (names.length) secrets[id] = values
    else delete secrets[id]
    await this.writeSecrets(secrets)
  }

  private async secrets(): Promise<Secrets> {
    const row = this.secretStore.credential(SECRETS_ID)
    if (!row) return {}
    const { plain } = await this.cipher.decrypt(row.secret)
    return secretsSchema.parse(JSON.parse(plain))
  }

  private async writeSecrets(secrets: Secrets): Promise<void> {
    const reason = await this.cipher.unavailable()
    if (reason) throw new OwltoError('secure_storage_unavailable', reason)
    this.secretStore.saveCredential(
      SECRETS_ID,
      SECRETS_TYPE,
      await this.cipher.encrypt(JSON.stringify(secrets))
    )
  }
}

/** The values for `names`, or null when one is missing. */
function pick(
  names: readonly string[],
  values: Record<string, string> | undefined
): Record<string, string> | null {
  const out: Record<string, string> = {}
  for (const name of names) {
    const value = values?.[name]
    if (value === undefined) return null
    out[name] = value
  }
  return out
}

function stringEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  )
}
