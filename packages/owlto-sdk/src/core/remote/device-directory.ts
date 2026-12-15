import { type DeviceDirectory, deviceDirectorySchema } from '../../shared/devices.js'

/** How the directory reaches the Macs this one drives. */
export type DirectoryTransport = {
  hosts(): { deviceId: string; name: string }[]
  online(deviceId: string): boolean
  directory(deviceId: string): Promise<unknown>
}

/** One of the user's other Macs as the Router sees it. */
export type DirectoryDevice = {
  deviceId: string
  name: string
  online: boolean
  /** Its projects and mini apps as last read; null before the first read or on an older Owlto. */
  contents: DeviceDirectory | null
}

/** A read older than this is read again before the Router's next batch. */
const FRESH_MS = 60_000
/** How long a batch waits for the reads; a slow Mac keeps what was known. */
const READ_WAIT_MS = 1_500

/**
 * The projects and mini apps on each Mac this one drives, read when the Mac comes online and
 * again before a Router batch once the last read is a minute old. Kept in memory only: a Mac
 * that has been offline since this one started is listed with nothing known.
 */
export class DeviceDirectoryCache {
  private readonly known = new Map<string, { contents: DeviceDirectory; at: number }>()
  private readonly reading = new Map<string, Promise<void>>()
  constructor(
    private readonly deps: {
      transport: DirectoryTransport
      /** Whether Remote Router is running, so other Macs can be reached at all. */
      enabled(): boolean
      now?: () => number
    }
  ) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }
  private hosts(): { deviceId: string; name: string }[] {
    if (!this.deps.enabled()) return []
    return this.deps.transport.hosts()
  }

  /** The user's other Macs, sorted by name, with what is known of each. */
  devices(): DirectoryDevice[] {
    return this.hosts()
      .map((host) => ({
        deviceId: host.deviceId,
        name: host.name,
        online: this.deps.transport.online(host.deviceId),
        contents: this.known.get(host.deviceId)?.contents ?? null
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId))
  }

  /** Connections changed: reads each online Mac that has not been read lately. */
  connectionsChanged(): void {
    const hosts = new Set(this.hosts().map((h) => h.deviceId))
    for (const id of this.known.keys()) if (!hosts.has(id)) this.known.delete(id)
    void this.refresh()
  }

  /** Reads the online Macs whose last read is stale, waiting at most a moment for them. */
  async refresh(): Promise<void> {
    const now = this.now()
    const reads = this.hosts()
      .filter((h) => this.deps.transport.online(h.deviceId))
      .filter((h) => {
        const known = this.known.get(h.deviceId)
        return !known || now - known.at >= FRESH_MS
      })
      .map((h) => this.read(h.deviceId))
    if (!reads.length) return
    let timer: NodeJS.Timeout | undefined
    await Promise.race([
      Promise.allSettled(reads),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, READ_WAIT_MS)
        timer.unref?.()
      })
    ])
    clearTimeout(timer)
  }

  private read(deviceId: string): Promise<void> {
    const running = this.reading.get(deviceId)
    if (running) return running
    const read = this.deps.transport
      .directory(deviceId)
      .then((reply) => {
        const parsed = deviceDirectorySchema.safeParse(reply)
        if (parsed.success) this.known.set(deviceId, { contents: parsed.data, at: this.now() })
      })
      .catch(() => {
        // An older Owlto or a dropped connection: keep what was known.
      })
      .finally(() => this.reading.delete(deviceId))
    this.reading.set(deviceId, read)
    return read
  }
}
