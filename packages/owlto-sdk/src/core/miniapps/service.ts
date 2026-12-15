import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'
import {
  MINIAPP_SCHEME,
  type MiniappAppearance,
  type MiniappBuild,
  type MiniappManifest,
  type MiniappSummary,
  type MiniappSurfaceKind,
  miniappIdSchema,
  miniappManifestSchema
} from '../../shared/miniapps.js'
import {
  SANDBOXED_CONTENT_TYPES,
  sandboxedCsp,
  sandboxedNotFound,
  sandboxedRequest,
  serveSandboxedFile
} from '../app/sandboxed-files.js'
import { buildMiniapp, withMiniappAppearance } from './builder.js'

export type MiniappWindowSize = { width: number; height: number }

/**
 * Files a mini app build needs from the host install: the esbuild binary, and the bundled
 * folders under `resources/` (`miniapp-runtime`, `miniapp-template`, `miniapp-skill`).
 */
export type MiniappResources = {
  esbuild(): string
  resource(name: string): string
}

/** `owlto.app.json` as read: checked, or why it does not parse. */
export type ManifestRead = { ok: true; manifest: MiniappManifest } | { ok: false; problem: string }

/** `owlto.app.json` before checking; anything may be missing or mistyped. */
type RawManifest = {
  name?: unknown
  surfaces?: {
    window?: { size?: { width?: unknown; height?: unknown } }
    panel?: { size?: { width?: unknown; height?: unknown } }
  }
}

/** The largest built file the scheme serves. */
const MAX_FILE_BYTES = 8 * 1024 * 1024

/**
 * Mini apps: finds them under `home`, checks their manifests and builds them, and serves
 * their built files and the shared runtime on `owlto-miniapp://`. Calls that reach Owlto's
 * capabilities go to `MiniappBridge`; only `ping` is answered here.
 */
export class MiniappService {
  private readonly builds = new Map<string, Promise<MiniappBuild>>()
  private readonly lastBuilds = new Map<string, MiniappBuild>()

  constructor(
    /** The Apps folder, read on each use: the user can move it. */
    private readonly homeFolder: () => string,
    /** Told after each successful build, so open surfaces can load the new files. */
    private readonly built: (appId: string) => void = () => {},
    /** Told whenever the list of apps or their build state may have changed. */
    private readonly changed: () => void = () => {},
    /** The hosts the user approved for an app; only declared ones reach its page. */
    private readonly approvedHosts: (appId: string) => string[] = () => [],
    /** Owlto's theme and language, marked on each app page it serves; null leaves pages as built. */
    private readonly appearance: () => MiniappAppearance | null = () => null,
    /** Where this install keeps esbuild and the bundled mini app folders. */
    private readonly resources: MiniappResources | null = null
  ) {}

  private requireResources(): MiniappResources {
    if (!this.resources) throw new Error('Mini app resources are not available here.')
    return this.resources
  }

  private home(): string {
    return this.homeFolder()
  }

  /**
   * Makes a new app folder from the scaffold: the manifest with its name, and a React entry
   * that builds as it is. Refuses an id already taken, so it never overwrites an app.
   */
  create(appId: string, name: string): { appId: string; folder: string; files: string[] } {
    const id = miniappIdSchema.parse(appId)
    const folder = this.dir(id)
    if (existsSync(folder)) throw new Error(`An app with the id "${id}" already exists.`)
    mkdirSync(this.home(), { recursive: true })
    cpSync(this.requireResources().resource('miniapp-template'), folder, { recursive: true })
    const manifest = { name: name.trim().slice(0, 80), permissions: [], surfaces: { window: {} } }
    writeFileSync(join(folder, 'owlto.app.json'), `${JSON.stringify(manifest, null, 2)}\n`)
    this.changed()
    return { appId: id, folder, files: listFiles(folder) }
  }

  /**
   * Why a report may not point at this app yet, as a sentence for the agent, or null when it
   * may: the app exists and its latest build this session passed.
   */
  reportProblem(appId: string): string | null {
    const id = miniappIdSchema.safeParse(appId)
    if (!id.success || !existsSync(join(this.dir(id.data), 'owlto.app.json')))
      return `There is no mini app "${appId}" in the Apps folder. Use the app's folder name as ref.`
    const build = this.lastBuild(id.data)
    if (!build) return `Build "${id.data}" with app_build first, and fix any errors it reports.`
    if (!build.ok)
      return `The last build of "${id.data}" failed. Fix the errors app_build reported and build again until it passes.`
    return null
  }

  /**
   * Deletes the app's folder from the Apps folder: its source, its build output under
   * `.owlto`, and anything else in it. Waits for a build in progress first, so the build cannot
   * write the folder back. Throws when there is no such app. The data Owlto keeps for the app
   * elsewhere is `MiniappStore.forget`'s.
   */
  async remove(appId: string): Promise<void> {
    const id = miniappIdSchema.parse(appId)
    const folder = this.dir(id)
    if (!existsSync(folder) || !statSync(folder).isDirectory())
      throw new Error(`There is no mini app "${id}" in the Apps folder.`)
    await this.builds.get(id)?.catch(() => {})
    rmSync(folder, { recursive: true, force: true })
    this.lastBuilds.delete(id)
    this.changed()
  }

  /** The app's latest build this session, or null before one ran. */
  lastBuild(appId: string): MiniappBuild | null {
    return this.lastBuilds.get(appId) ?? null
  }

  list(): MiniappSummary[] {
    if (!existsSync(this.home())) return []
    return readdirSync(this.home(), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && miniappIdSchema.safeParse(entry.name).success)
      .map((entry) => this.summary(entry.name))
      .filter((summary): summary is MiniappSummary => summary !== null)
      .sort((a, b) => a.id.localeCompare(b.id))
  }

  build(appId: string): Promise<MiniappBuild> {
    const id = miniappIdSchema.parse(appId)
    const running = this.builds.get(id)
    if (running) return running
    const started = performance.now()
    const read = this.readManifest(id)
    const building: Promise<MiniappBuild> = read.ok
      ? buildMiniapp({ appId: id, appDir: this.dir(id), binary: this.requireResources().esbuild() })
      : Promise.resolve({
          appId: id,
          ok: false,
          durationMs: Math.round(performance.now() - started),
          log: `owlto.app.json: ${read.problem}`
        })
    const next = building
      .then((result) => {
        this.lastBuilds.set(id, result)
        if (result.ok) this.built(id)
        this.changed()
        return result
      })
      .finally(() => this.builds.delete(id))
    this.builds.set(id, next)
    return next
  }

  /** One call from an app's frame; the renderer already checked which frame sent it. */
  call(appId: string, method: string, args: unknown): unknown {
    miniappIdSchema.parse(appId)
    if (method === 'ping') return { pong: true, at: Date.now() }
    if (method === 'echo') return args ?? null
    throw new Error(`Unknown method: ${method}`)
  }

  /** `owlto-miniapp://<appId>/…`: the app's build, or the shared runtime under `__owlto/`. */
  async serve(request: Request): Promise<Response> {
    const read = sandboxedRequest(request, MINIAPP_SCHEME)
    if (!read || !miniappIdSchema.safeParse(read.host).success) return sandboxedNotFound()
    if (read.parts[0] === '__owlto' && read.parts.length === 2) {
      return this.serveRuntime(read.parts[1] ?? '', request.method)
    }
    return serveSandboxedFile({
      base: join(this.dir(read.host), '.owlto', 'build'),
      parts: read.parts,
      type: read.type,
      method: request.method,
      limit: MAX_FILE_BYTES,
      page: (html) => {
        const appearance = this.appearance()
        return appearance ? withMiniappAppearance(html, appearance) : html
      },
      csp: sandboxedCsp({ hosts: this.allowedHosts(read.host) })
    })
  }

  private async serveRuntime(file: string, method: string): Promise<Response> {
    const type = SANDBOXED_CONTENT_TYPES[extname(file).toLowerCase()]
    if (!type || !/^[a-z0-9-]+\.(js|css)$/.test(file)) return sandboxedNotFound()
    let body: Buffer
    try {
      // Owlto's own files, named by the pattern above, so a plain read is enough here.
      body = await readFile(join(this.requireResources().resource('miniapp-runtime'), file))
    } catch {
      return sandboxedNotFound()
    }
    const headers = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Type': type,
      'Content-Security-Policy': sandboxedCsp(),
      'Access-Control-Allow-Origin': '*'
    }
    if (method === 'HEAD') return new Response(null, { status: 200, headers })
    return new Response(new Uint8Array(body), { status: 200, headers })
  }

  private dir(appId: string): string {
    return join(this.home(), appId)
  }

  /** The Apps folder, where every app has its own folder. */
  appsFolder(): string {
    return this.home()
  }

  /** The app's folder, whether or not it exists. */
  folder(appId: string): string {
    return this.dir(miniappIdSchema.parse(appId))
  }

  /**
   * The hosts the app's page may reach: those it declares under `network.hosts`, with the
   * `network` permission, that the user approved. Sorted, for a stable policy.
   */
  allowedHosts(appId: string): string[] {
    const read = this.readManifest(appId)
    if (!read.ok || !read.manifest.permissions.includes('network')) return []
    const declared = new Set(read.manifest.network?.hosts ?? [])
    return [...new Set(this.approvedHosts(appId))].filter((host) => declared.has(host)).sort()
  }

  /** `owlto.app.json`, checked against the manifest schema. */
  readManifest(appId: string): ManifestRead {
    const raw = this.manifest(appId)
    if (!raw) return { ok: false, problem: 'missing, or not valid JSON.' }
    const parsed = miniappManifestSchema.safeParse(raw)
    if (parsed.success) return { ok: true, manifest: parsed.data }
    const issue = parsed.error.issues[0]
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : ''
    return { ok: false, problem: `${where}${issue?.message ?? 'not a valid manifest.'}` }
  }

  /**
   * How the app opens, from `surfaces` in its manifest: as a floating panel when it declares
   * `panel`, otherwise in a window; with that surface's size, within limits.
   */
  surface(appId: string): { kind: MiniappSurfaceKind; size: MiniappWindowSize } {
    const surfaces = this.manifest(miniappIdSchema.parse(appId))?.surfaces
    const clamp = (value: unknown, fallback: number, max: number) =>
      typeof value === 'number' && Number.isFinite(value)
        ? Math.round(Math.min(Math.max(value, 320), max))
        : fallback
    if (surfaces?.panel && typeof surfaces.panel === 'object') {
      const size = surfaces.panel.size
      return {
        kind: 'panel',
        size: { width: clamp(size?.width, 680, 1200), height: clamp(size?.height, 420, 900) }
      }
    }
    const size = surfaces?.window?.size
    return {
      kind: 'window',
      size: { width: clamp(size?.width, 420, 1600), height: clamp(size?.height, 600, 1600) }
    }
  }

  /**
   * `owlto.app.json` as raw JSON, or null when it is missing or not an object. The list and
   * the window size read it leniently, so an app with a broken manifest still shows up.
   */
  private manifest(appId: string): RawManifest | null {
    try {
      const parsed: unknown = JSON.parse(
        readFileSync(join(this.dir(appId), 'owlto.app.json'), 'utf8')
      )
      return parsed && typeof parsed === 'object' ? (parsed as RawManifest) : null
    } catch {
      return null
    }
  }

  private summary(appId: string): MiniappSummary | null {
    const manifest = this.manifest(appId)
    if (!manifest) return null
    const name =
      typeof manifest.name === 'string' && manifest.name.trim()
        ? manifest.name.trim().slice(0, 80)
        : appId
    let builtAt: string | null = null
    try {
      builtAt = statSync(join(this.dir(appId), '.owlto', 'build', 'index.html')).mtime.toISOString()
    } catch {}
    return { id: appId, name, builtAt }
  }
}

/** Every file under `folder`, relative and sorted, skipping the build output. */
function listFiles(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .filter((path) => !path.startsWith('.owlto'))
    .sort()
}
