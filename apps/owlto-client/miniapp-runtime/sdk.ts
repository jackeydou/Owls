/**
 * `@owlto/app`: how a mini app talks to Owlto. Its only channel is postMessage to
 * the page that frames it; that page checks the message came from this frame and forwards
 * the call to main. Built into resources/miniapp-runtime/owlto-app.js.
 */

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void }
type Listener = (data: unknown) => void

const CALL = 'owlto-miniapp:call'
const RESULT = 'owlto-miniapp:result'
const EVENT = 'owlto-miniapp:event'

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
  } else if (message.type === EVENT && typeof message.name === 'string') {
    for (const listener of listeners.get(message.name) ?? []) listener(message.data)
  }
})

export function call<T = unknown>(method: string, args?: unknown): Promise<T> {
  lastId += 1
  const id = lastId
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: (value) => resolve(value as T), reject })
    // The parent is Owlto's own page; a sandboxed frame has an opaque origin, so '*' it is.
    window.parent.postMessage({ type: CALL, id, method, args }, '*')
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

type AiOptions = { system?: string }

export const owlto = {
  ai: {
    complete: (prompt: string, options?: AiOptions) =>
      call<string>('ai.complete', { prompt, system: options?.system ?? null }),
    json: <T = unknown>(prompt: string, schema: Record<string, unknown>, options?: AiOptions) =>
      call<T>('ai.json', { prompt, schema, system: options?.system ?? null })
  },
  storage: {
    get: <T = unknown>(key: string) => call<T | null>('storage.get', { key }),
    set: (key: string, value: unknown) => call<null>('storage.set', { key, value }).then(() => {}),
    delete: (key: string) => call<null>('storage.delete', { key }).then(() => {}),
    keys: () => call<string[]>('storage.keys', {})
  },
  on,
  ping: () => call<{ pong: true; at: number; sincePress: number | null }>('ping')
}
