import { createRequire } from 'node:module'
import {
  type BrowserWindow,
  ClipboardItem,
  clipboard,
  type DesktopCapturerSource,
  desktopCapturer,
  screen,
  shell,
  systemPreferences
} from 'electron'
import type { MiniappMacAccess, MiniappSourceApp } from '../../shared/miniapps.js'

/** The part of `@owlto/mac-system` Owlto uses. */
type SystemBinding = {
  frontmostApp(): { pid: number; name?: string | null; bundleId?: string | null } | null
  accessibilityTrusted(): boolean
  selectedText(pid: number): Promise<string | null>
  activate(pid: number): boolean
  pressPaste(): boolean
}

/** The most text one selection read or write carries. */
export const MINIAPP_TEXT_LIMIT = 100_000
/** The longest edge of a screen capture, so it stays under the AI image limit. */
const CAPTURE_EDGE = 2560
/** After the panel hides and the source app comes forward, before ⌘V. */
const FOCUS_SETTLE_MS = 120
/** After ⌘V: apps read the clipboard after the key, so it is put back only then. */
const PASTE_SETTLE_MS = 400

const SETTINGS_PANES: Record<MiniappMacAccess, string> = {
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
}

/** A system call macOS refused because Owlto lacks `access`; the app's window offers Settings. */
export class MiniappAccessError extends Error {
  constructor(
    readonly access: MiniappMacAccess,
    message: string
  ) {
    super(message)
  }
}

const needsAccessibility = () =>
  new MiniappAccessError(
    'accessibility',
    'Owlto needs Accessibility access for this. Turn on Owlto in System Settings → Privacy & Security → Accessibility.'
  )
const needsScreen = () =>
  new MiniappAccessError(
    'screen',
    'Owlto needs Screen Recording access for this. Turn on Owlto in System Settings → Privacy & Security → Screen Recording, then reopen Owlto.'
  )

/**
 * Loads the native helper only when a system call needs it: it exists only for macOS on Apple
 * silicon and throws when loaded anywhere else, so it cannot be a top-level import.
 */
function loadBinding(): SystemBinding | null {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') return null
  try {
    return createRequire(__filename)('@owlto/mac-system') as SystemBinding
  } catch (error) {
    console.warn('[miniapps] the system helper did not load:', (error as Error).message)
    return null
  }
}

type Source = { pid: number; app: MiniappSourceApp }

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Mini apps' system calls, which act on the app the user was in when Owlto showed the mini
 * app: its name, the text selected in it (through Accessibility only, never the clipboard),
 * writing text into it, and a capture of the screen. Owlto is the only app macOS knows here,
 * so it holds the Accessibility and Screen Recording access, and the bridge checks each mini
 * app's own grant before any of these run.
 */
export class MiniappSystem {
  private loaded: SystemBinding | null | undefined
  /** By app id: the app in front when Owlto last showed it, or null when that was Owlto. */
  private readonly sources = new Map<string, Source | null>()

  constructor(private readonly load: () => SystemBinding | null = loadBinding) {}

  private native(): SystemBinding | null {
    if (this.loaded === undefined) this.loaded = this.load()
    return this.loaded
  }

  /**
   * Notes the app in front just before Owlto shows `appId`. None when that is Owlto itself, as
   * when the app opens from Owlto's list.
   */
  remember(appId: string): void {
    const front = this.native()?.frontmostApp() ?? null
    this.sources.set(
      appId,
      front && front.pid !== process.pid
        ? { pid: front.pid, app: { name: front.name ?? null, bundleId: front.bundleId ?? null } }
        : null
    )
  }

  /** Forgets the app that was in front for `appId`, such as when it is deleted. */
  forget(appId: string): void {
    this.sources.delete(appId)
  }

  /** The app `appId`'s system calls act on, or null. */
  source(appId: string): MiniappSourceApp | null {
    return this.sources.get(appId)?.app ?? null
  }

  /** Whether macOS gives Owlto each access, without asking. */
  macAccess(): Record<MiniappMacAccess, boolean> {
    if (process.platform !== 'darwin') return { accessibility: false, screen: false }
    return {
      accessibility: systemPreferences.isTrustedAccessibilityClient(false),
      screen: systemPreferences.getMediaAccessStatus('screen') === 'granted'
    }
  }

  /** Asks macOS to list Owlto under `access`, then opens that setting for the user. */
  async openSettings(access: MiniappMacAccess): Promise<void> {
    if (process.platform !== 'darwin') return
    if (access === 'accessibility') systemPreferences.isTrustedAccessibilityClient(true)
    await shell.openExternal(SETTINGS_PANES[access])
  }

  /** The text selected in the source app, or null with no source or no selection it reports. */
  async selection(appId: string): Promise<string | null> {
    const source = this.sources.get(appId)
    if (!source) return null
    const text = await this.accessible().selectedText(source.pid)
    return text ? text.slice(0, MINIAPP_TEXT_LIMIT) : null
  }

  /**
   * Writes `text` into the source app where its cursor is: puts it on the clipboard, hides the
   * calling panel, brings the source app forward, and presses ⌘V there. The clipboard is put
   * back afterwards, unless something else changed it meanwhile.
   */
  async insertText(appId: string, text: string, hidePanel: () => void): Promise<void> {
    const source = this.sources.get(appId)
    if (!source)
      throw new Error(
        'There is no app to write into. Open this mini app with its hotkey from the app to write into.'
      )
    const native = this.accessible()
    const saved = await saveClipboard()
    await clipboard.writeText(text)
    hidePanel()
    native.activate(source.pid)
    await delay(FOCUS_SETTLE_MS)
    const pressed = native.pressPaste()
    await delay(PASTE_SETTLE_MS)
    if (saved && (await clipboard.readText()) === text) await restoreClipboard(saved)
    if (!pressed) throw needsAccessibility()
  }

  /**
   * Captures the display under the pointer as a JPEG data URL. The calling window is left out
   * of the capture.
   */
  async captureScreen(
    window: BrowserWindow | null
  ): Promise<{ image: string; width: number; height: number }> {
    if (
      process.platform === 'darwin' &&
      systemPreferences.getMediaAccessStatus('screen') === 'denied'
    )
      throw needsScreen()
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const width = display.size.width * display.scaleFactor
    const height = display.size.height * display.scaleFactor
    const scale = Math.min(1, CAPTURE_EDGE / Math.max(width, height))
    const size = { width: Math.round(width * scale), height: Math.round(height * scale) }
    window?.setContentProtection(true)
    let sources: DesktopCapturerSource[]
    try {
      sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
    } finally {
      if (window && !window.isDestroyed()) window.setContentProtection(false)
    }
    // Without access macOS still answers, with only the wallpaper; the first call is also what
    // lists Owlto in Settings.
    if (
      process.platform === 'darwin' &&
      systemPreferences.getMediaAccessStatus('screen') !== 'granted'
    )
      throw needsScreen()
    const source = sources.find((one) => one.display_id === String(display.id)) ?? sources[0]
    if (!source || source.thumbnail.isEmpty()) throw needsScreen()
    const captured = source.thumbnail.getSize()
    return {
      image: `data:image/jpeg;base64,${source.thumbnail.toJPEG(85).toString('base64')}`,
      width: captured.width,
      height: captured.height
    }
  }

  /** The helper, once Owlto has Accessibility access. */
  private accessible(): SystemBinding {
    const native = this.native()
    if (!native)
      throw new Error('Reading and writing other apps works only on a Mac with Apple silicon.')
    if (!native.accessibilityTrusted()) throw needsAccessibility()
    return native
  }
}

/** A copy of everything on the clipboard, every type of every item; null if it cannot be read. */
async function saveClipboard(): Promise<ClipboardItem[] | null> {
  try {
    const items = await clipboard.read()
    return await Promise.all(
      items.map(
        async (item) =>
          new ClipboardItem(
            Object.fromEntries(
              await Promise.all(item.types.map(async (type) => [type, await item.getType(type)]))
            )
          )
      )
    )
  } catch (error) {
    console.warn('[miniapps] could not save the clipboard:', (error as Error).message)
    return null
  }
}

async function restoreClipboard(saved: ClipboardItem[]): Promise<void> {
  if (saved.length === 0) clipboard.clear()
  else await clipboard.write(saved)
}
