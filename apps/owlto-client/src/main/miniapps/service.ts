import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'
import {
  MINIAPP_SCHEME,
  type MiniappBuild,
  type MiniappSummary,
  miniappIdSchema
} from '../../shared/miniapps.js'
import {
  SANDBOXED_CONTENT_TYPES,
  sandboxedCsp,
  sandboxedNotFound,
  sandboxedRequest,
  serveSandboxedFile
} from '../app/sandboxed-files.js'
import type { MiniappWindowSize } from './app-windows.js'
import { buildMiniapp, esbuildBinary, miniappResource, miniappRuntimeDir } from './builder.js'

/** The parts of `owlto.app.json` the spike reads; anything may be missing or mistyped. */
type Manifest = {
  name?: unknown
  surfaces?: { window?: { size?: { width?: unknown; height?: unknown } } }
}

/** The largest built file the scheme serves. */
const MAX_FILE_BYTES = 8 * 1024 * 1024

/**
 * Mini apps (spike): finds them under `home`, builds them, serves their built files and the
 * shared runtime on `owlto-miniapp://`, and answers their calls. The only calls are fakes
 * that measure the round trip.
 */
export class MiniappService {
  private readonly builds = new Map<string, Promise<MiniappBuild>>()
  private readonly lastBuilds = new Map<string, MiniappBuild>()
  /** When main last saw the Quick Window hotkey, for timing the first call after it. */
  private pressedAt: number | null = null

  constructor(
    /** The Apps folder, read on each use: the user can move it. */
    private readonly homeFolder: () => string,
    /** Told after each successful build, so open surfaces can load the new files. */
    private readonly built: (appId: string) => void = () => {},
    /** Told whenever the list of apps or their build state may have changed. */
    private readonly changed: () => void = () => {}
  ) {}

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
    cpSync(miniappResource('miniapp-template'), folder, { recursive: true })
    const manifest = { name: name.trim().slice(0, 80), surfaces: { window: {} } }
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
    const next = buildMiniapp({ appId: id, appDir: this.dir(id), binary: esbuildBinary() })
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

  hotkeyPressed(at: number): void {
    this.pressedAt = at
  }

  /** One call from an app's frame; the renderer already checked which frame sent it. */
  call(appId: string, method: string, args: unknown): unknown {
    miniappIdSchema.parse(appId)
    if (method === 'ping') {
      const at = Date.now()
      return { pong: true, at, sincePress: this.pressedAt === null ? null : at - this.pressedAt }
    }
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
      limit: MAX_FILE_BYTES
    })
  }

  private async serveRuntime(file: string, method: string): Promise<Response> {
    const type = SANDBOXED_CONTENT_TYPES[extname(file).toLowerCase()]
    if (!type || !/^[a-z0-9-]+\.(js|css)$/.test(file)) return sandboxedNotFound()
    let body: Buffer
    try {
      // Owlto's own files, named by the pattern above, so a plain read is enough here.
      body = await readFile(join(miniappRuntimeDir(), file))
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

  /** The app's window size from `surfaces.window.size` in its manifest, within limits. */
  windowSize(appId: string): MiniappWindowSize {
    const size = this.manifest(miniappIdSchema.parse(appId))?.surfaces?.window?.size
    const clamp = (value: unknown, fallback: number) =>
      typeof value === 'number' && Number.isFinite(value)
        ? Math.round(Math.min(Math.max(value, 320), 1600))
        : fallback
    return { width: clamp(size?.width, 420), height: clamp(size?.height, 600) }
  }

  /** `owlto.app.json`, or null when it is missing or not JSON. Fields are checked by readers. */
  private manifest(appId: string): Manifest | null {
    try {
      const parsed: unknown = JSON.parse(
        readFileSync(join(this.dir(appId), 'owlto.app.json'), 'utf8')
      )
      return parsed && typeof parsed === 'object' ? (parsed as Manifest) : null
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
