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

/**
 * One worker: its connection to the gate, its page, and its queue of scripts. A worker keeps
 * one slot, so its scripts stay in one queue even when the connection under them changes.
 */
type Slot = {
  key: string
  /** The gate endpoint the next connection uses; a revoked worker gets a new one. */
  endpoint: string
  browser: Promise<Browser> | null
  page: Page | null
  queue: Promise<unknown>
  /** Scripts queued or running; the slot is dropped once none are and it has no connection. */
  pending: number
}

const slots = new Map<string, Slot>()
let shotSeq = 0

function connect(slot: Slot): Promise<Browser> {
  if (slot.browser) return slot.browser
  const attempt: Promise<Browser> = chromium.connectOverCDP(slot.endpoint).then(
    (browser) => {
      browser.once('disconnected', () => dropConnection(slot, attempt))
      return browser
    },
    (error: unknown) => {
      dropConnection(slot, attempt)
      throw error
    }
  )
  slot.browser = attempt
  return attempt
}

/** Forgets a connection that closed, so the next script in the queue opens a fresh one. */
function dropConnection(slot: Slot, attempt: Promise<Browser>): void {
  if (slot.browser !== attempt) return
  slot.browser = null
  slot.page = null
  release(slot)
}

function release(slot: Slot): void {
  if (slot.pending === 0 && !slot.browser && slots.get(slot.key) === slot) slots.delete(slot.key)
}

/** Moves the slot to a new endpoint, closing the connection the old one opened. */
async function switchEndpoint(slot: Slot, endpoint: string): Promise<void> {
  if (slot.endpoint === endpoint) return
  const old = slot.browser
  slot.endpoint = endpoint
  slot.browser = null
  slot.page = null
  const browser = await old?.catch(() => null)
  await browser?.close().catch(() => {})
}

async function pageFor(slot: Slot): Promise<{ page: Page; context: BrowserContext }> {
  const browser = await connect(slot)
  const context = browser.contexts()[0]
  if (!context) throw new Error('Owlto’s browser is not ready. Try again.')
  if (!slot.page || slot.page.isClosed())
    slot.page = context.pages()[0] ?? (await context.newPage())
  return { page: slot.page, context }
}

async function run(slot: Slot, request: BrowserHostRequest): Promise<BrowserHostReply> {
  try {
    await switchEndpoint(slot, request.endpoint)
    const { page, context } = await pageFor(slot)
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
  if (!slot) {
    slot = {
      key: request.key,
      endpoint: request.endpoint,
      browser: null,
      page: null,
      queue: Promise.resolve(),
      pending: 0
    }
    slots.set(request.key, slot)
  }
  const current = slot
  current.pending += 1
  const next = current.queue.then(() => run(current, request))
  current.queue = next.catch(() => {})
  void next.then((reply) => {
    current.pending -= 1
    release(current)
    process.parentPort.postMessage(reply)
  })
}

process.parentPort.on('message', (event) => {
  const request = event.data as BrowserHostRequest
  if (request.type === 'run') enqueue(request)
})
