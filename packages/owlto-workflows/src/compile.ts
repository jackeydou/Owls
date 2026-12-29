import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import { SDK_GLOBAL } from './protocol.js'
import type { WorkflowLanguage } from './types.js'

/** Changes whenever compiled output would differ, so old builds are not reused. */
const COMPILER_VERSION = 2

/** What a script may import the SDK as. `cloudflare:workers` keeps Cloudflare scripts working. */
export const SDK_SPECIFIERS = ['owlto:workflows', 'cloudflare:workers'] as const

const SHIM_FILE = 'owlto-workflows.mjs'
const SHIM = `// Written by Owlto: the SDK classes the workflow runner provides.
const sdk = globalThis[Symbol.for(${JSON.stringify(SDK_GLOBAL)})]
if (!sdk) throw new Error('Workflow scripts run only inside the Owlto workflow runner.')
export const WorkflowEntrypoint = sdk.WorkflowEntrypoint
export const NonRetryableError = sdk.NonRetryableError
export const agent = sdk.agent
export const claude = sdk.claude
export const codex = sdk.codex
export const grok = sdk.grok
export const cursor = sdk.cursor
export const antigravity = sdk.antigravity
export const agy = sdk.agy
export const z = sdk.z
`
/** `import { z } from 'zod'` gets the runner's zod, so schemas are the ones the runner reads. */
const ZOD_SHIM_FILE = 'owlto-zod.mjs'
const ZOD_SHIM = `// Written by Owlto: the zod the workflow runner provides.
const sdk = globalThis[Symbol.for(${JSON.stringify(SDK_GLOBAL)})]
if (!sdk) throw new Error('Workflow scripts run only inside the Owlto workflow runner.')
export const z = sdk.z
export default sdk.z
`

export const sourceHash = (language: WorkflowLanguage, source: string) =>
  createHash('sha256').update(`${COMPILER_VERSION}\0${language}\0${source}`).digest('hex')

/**
 * Turns a script into an ES module the runner can import: TypeScript loses its types
 * (Node's own `stripTypeScriptTypes`, so enums and namespaces work but type-only tools such
 * as decorators metadata do not), and SDK imports point at the runner's shim. A script is one
 * file: it may import Node built-ins (`node:fs`, …), `zod`, and use `fetch`, not other npm
 * packages or other files.
 */
export function compileWorkflow(language: WorkflowLanguage, source: string): string {
  let code = source
  if (language === 'ts') {
    if (typeof stripTypeScriptTypes !== 'function')
      throw new Error(
        'This Owlto build cannot compile TypeScript workflows; save the script as JavaScript.'
      )
    try {
      code = stripTypeScriptTypes(source, { mode: 'transform' })
    } catch (error) {
      throw new Error(`The TypeScript does not compile: ${(error as Error).message}`)
    }
  }
  const specifiers = SDK_SPECIFIERS.map((s) => s.replace(':', '\\:')).join('|')
  return code
    .replace(
      new RegExp(`(\\bfrom\\s*|\\bimport\\s*\\(?\\s*)(['"])(?:${specifiers})\\2`, 'g'),
      `$1$2./${SHIM_FILE}$2`
    )
    .replace(/(\bfrom\s*|\bimport\s*\(?\s*)(['"])zod(?:\/v4)?\2/g, `$1$2./${ZOD_SHIM_FILE}$2`)
}

/**
 * Writes the compiled script into `buildDir` once per source hash and returns its path. The
 * database holds the source, so a missing build is written again from it.
 */
export function buildWorkflow(
  buildDir: string,
  input: { language: WorkflowLanguage; source: string; hash: string }
): string {
  mkdirSync(buildDir, { recursive: true })
  const shim = join(buildDir, SHIM_FILE)
  // Rewritten when an update adds exports, since every build imports the one shim.
  if (!existsSync(shim) || readFileSync(shim, 'utf8') !== SHIM) writeAtomic(shim, SHIM)
  const zodShim = join(buildDir, ZOD_SHIM_FILE)
  if (!existsSync(zodShim) || readFileSync(zodShim, 'utf8') !== ZOD_SHIM)
    writeAtomic(zodShim, ZOD_SHIM)
  const file = join(buildDir, `${input.hash}.mjs`)
  if (!existsSync(file)) writeAtomic(file, compileWorkflow(input.language, input.source))
  return file
}

function writeAtomic(file: string, text: string): void {
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(temporary, text)
  renameSync(temporary, file)
}
