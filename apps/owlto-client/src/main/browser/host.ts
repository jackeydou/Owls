/**
 * The browser host: an Electron utility process that runs worker scripts with Playwright
 * against Owlto's own browser tabs, reached through the main process's CDP gate. It lives
 * outside the main process so a script that hangs or crashes only takes this process down.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import type { BrowserHostReply, BrowserHostRequest } from './protocol.js'
import { runBrowserCode } from './run-code.js'
import { runRestrictedBrowserCode } from './sandbox.js'

/** One worker: its connection to the gate, its page, and its queue of scripts. */
type Slot = {
  endpoint: string
  browser: Promise<Browser> | null
  page: Page | null
  queue: Promise<unknown>
}

const slots = new Map<string, Slot>()
let shotSeq = 0

function connect(slot: Slot, key: string): Promise<Browser> {
  const forget = () => {
    if (slots.get(key) === slot) slots.delete(key)
  }
  slot.browser ??= chromium.connectOverCDP(slot.endpoint).then(
    (browser) => {
      browser.once('disconnected', forget)
      return browser
    },
    (error: unknown) => {
      forget()
      throw error
    }
  )
  return slot.browser
}

async function pageFor(slot: Slot, key: string): Promise<{ page: Page; context: BrowserContext }> {
  const browser = await connect(slot, key)
  const context = browser.contexts()[0]
  if (!context) throw new Error('Owlto’s browser is not ready. Try again.')
  if (!slot.page || slot.page.isClosed())
    slot.page = context.pages()[0] ?? (await context.newPage())
  return { page: slot.page, context }
}

async function run(slot: Slot, request: BrowserHostRequest): Promise<BrowserHostReply> {
  try {
    const { page, context } = await pageFor(slot, request.key)
    const runCode = request.mode === 'full' ? runBrowserCode : runRestrictedBrowserCode
    const outcome = await runCode(
      request.code,
      { page, context },
      request.timeoutMs,
      async (bytes) => {
        await mkdir(request.shotsDir, { recursive: true })
        shotSeq += 1
        const path = join(request.shotsDir, `${Date.now()}-${shotSeq}.png`)
        await writeFile(path, bytes)
        return path
      }
    )
    return { type: 'result', id: request.id, ...outcome }
  } catch (error) {
    return {
      type: 'result',
      id: request.id,
      ok: false,
      text: error instanceof Error ? error.message : String(error)
    }
  }
}

/** Runs one worker's scripts in order, so two calls never race on the same page. */
function enqueue(request: BrowserHostRequest): void {
  let slot = slots.get(request.key)
  if (!slot || slot.endpoint !== request.endpoint) {
    slot = { endpoint: request.endpoint, browser: null, page: null, queue: Promise.resolve() }
    slots.set(request.key, slot)
  }
  const current = slot
  const next = current.queue.then(() => run(current, request))
  current.queue = next.catch(() => {})
  void next.then((reply) => process.parentPort.postMessage(reply))
}

process.parentPort.on('message', (event) => {
  const request = event.data as BrowserHostRequest
  if (request.type === 'run') enqueue(request)
})
