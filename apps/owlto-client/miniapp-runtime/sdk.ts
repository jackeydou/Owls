/**
 * `@owlto/app`: how a mini app talks to Owlto. Its only channel is postMessage to
 * the page that frames it; that page checks the message came from this frame and forwards
 * the call to main. Built into resources/miniapp-runtime/owlto-app.js.
 */

type Pending = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  onText?: (text: string) => void
}
type Listener = (data: unknown) => void

const CALL = 'owlto-miniapp:call'
const RESULT = 'owlto-miniapp:result'
const EVENT = 'owlto-miniapp:event'
const PARTIAL = 'owlto-miniapp:partial'
const ESCAPE = 'owlto-miniapp:escape'

const pending = new Map<number, Pending>()
const listeners = new Map<string, Set<Listener>>()
let lastId = 0

window.addEventListener('message', (event) => {
  if (event.source !== window.parent) return
  const data: unknown = event.data
  if (!data || typeof data !== 'object') return
  const message = data as Record<string, unknown>
  if (message.type === RESULT && typeof message.id === 'number') {
    const waiting = pending.get(message.id)
    if (!waiting) return
    pending.delete(message.id)
    if (message.ok === true) waiting.resolve(message.value)
    else waiting.reject(new Error(String(message.message ?? 'Owlto refused the call.')))
  } else if (message.type === PARTIAL && typeof message.id === 'number') {
    if (typeof message.text === 'string') pending.get(message.id)?.onText?.(message.text)
  } else if (message.type === EVENT && typeof message.name === 'string') {
    if (message.name === 'theme' || message.name === 'locale') {
      if (!applyAppearance(message.name, message.data)) return
    }
    for (const listener of listeners.get(message.name) ?? []) listener(message.data)
  }
})

export type Theme = 'light' | 'dark'
export type Locale = 'en' | 'zh-CN'

/**
 * Owlto marks the page with its theme and language when it serves it; base.css colors follow
 * `data-theme`. Returns whether the value changed, so listeners hear only real changes.
 */
function applyAppearance(name: 'theme' | 'locale', value: unknown): boolean {
  const root = document.documentElement
  if (name === 'theme') {
    if ((value !== 'light' && value !== 'dark') || root.dataset.theme === value) return false
    root.dataset.theme = value
    return true
  }
  if ((value !== 'en' && value !== 'zh-CN') || root.lang === value) return false
  root.lang = value
  return true
}

/** Owlto's theme: the page's mark, or the system's before Owlto marked it. */
function theme(): Theme {
  const marked = document.documentElement.dataset.theme
  if (marked === 'light' || marked === 'dark') return marked
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** Owlto's language. */
function locale(): Locale {
  return document.documentElement.lang === 'zh-CN' ? 'zh-CN' : 'en'
}

// Keys pressed in the frame never reach Owlto's page, so an Escape the app leaves alone is
// passed on: it hides a floating panel. An app that handles Escape itself calls
// `preventDefault()`.
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.defaultPrevented) {
    window.parent.postMessage({ type: ESCAPE }, '*')
  }
})

/**
 * Calls Owlto. With `onText`, Owlto streams the answer: it gets the whole text so far as the
 * agent writes it, and the call still resolves with the final answer.
 */
export function call<T = unknown>(
  method: string,
  args?: unknown,
  onText?: (text: string) => void
): Promise<T> {
  lastId += 1
  const id = lastId
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: (value) => resolve(value as T), reject, onText })
    // The parent is Owlto's own page; a sandboxed frame has an opaque origin, so '*' it is.
    window.parent.postMessage({ type: CALL, id, method, args, stream: Boolean(onText) }, '*')
  })
}

export function on(name: string, listener: Listener): () => void {
  let set = listeners.get(name)
  if (!set) {
    set = new Set()
    listeners.set(name, set)
  }
  set.add(listener)
  return () => set.delete(listener)
}

type AiOptions = {
  /** Instructions for the agent, apart from the request itself. */
  system?: string
  /** Up to 4 images as `data:image/...;base64,` URLs (PNG, JPEG, GIF, or WebP, 5 MB each). */
  images?: string[]
}
type CompleteOptions = AiOptions & {
  /** Streams the answer: called with the whole text so far as the agent writes it. */
  onText?: (text: string) => void
}

export const owlto = {
  ai: {
    complete: (prompt: string, options?: CompleteOptions) =>
      call<string>(
        'ai.complete',
        { prompt, system: options?.system ?? null, images: options?.images ?? null },
        options?.onText
      ),
    json: <T = unknown>(prompt: string, schema: Record<string, unknown>, options?: AiOptions) =>
      call<T>('ai.json', {
        prompt,
        schema,
        system: options?.system ?? null,
        images: options?.images ?? null
      })
  },
  system: {
    frontmostApp: () =>
      call<{ name: string | null; bundleId: string | null } | null>('system.frontmostApp', {}),
    selection: () => call<string | null>('system.selection', {}),
    insertText: (text: string) => call<null>('system.insertText', { text }).then(() => {}),
    captureScreen: () =>
      call<{ image: string; width: number; height: number }>('system.captureScreen', {})
  },
  storage: {
    get: <T = unknown>(key: string) => call<T | null>('storage.get', { key }),
    set: (key: string, value: unknown) => call<null>('storage.set', { key, value }).then(() => {}),
    delete: (key: string) => call<null>('storage.delete', { key }).then(() => {}),
    keys: () => call<string[]>('storage.keys', {})
  },
  on,
  theme,
  locale,
  ping: () => call<{ pong: true; at: number }>('ping')
}
