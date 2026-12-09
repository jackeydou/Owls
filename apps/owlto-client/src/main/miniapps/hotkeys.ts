import { globalShortcut } from 'electron'

export type MiniappHotkeyStatus = 'off' | 'on' | 'taken'

/**
 * The global hotkeys the user gave mini apps in their settings. `sync` registers exactly the
 * saved set; a combination macOS or another app already holds cannot register and reports
 * `taken` until it is changed or freed.
 */
export class MiniappHotkeys {
  /** Registered hotkeys, by app id. */
  private readonly held = new Map<string, string>()
  /** Apps whose saved hotkey could not register. */
  private readonly taken = new Set<string>()

  constructor(private readonly pressed: (appId: string) => void) {}

  sync(entries: readonly { appId: string; hotkey: string }[]): void {
    const wanted = new Map(entries.map((entry) => [entry.appId, entry.hotkey]))
    for (const [appId, hotkey] of this.held) {
      if (wanted.get(appId) === hotkey) continue
      globalShortcut.unregister(hotkey)
      this.held.delete(appId)
    }
    this.taken.clear()
    for (const [appId, hotkey] of wanted) {
      if (this.held.get(appId) === hotkey) continue
      if (globalShortcut.register(hotkey, () => this.pressed(appId))) this.held.set(appId, hotkey)
      else this.taken.add(appId)
    }
  }

  status(appId: string): MiniappHotkeyStatus {
    if (this.held.has(appId)) return 'on'
    return this.taken.has(appId) ? 'taken' : 'off'
  }

  stop(): void {
    this.sync([])
  }
}
