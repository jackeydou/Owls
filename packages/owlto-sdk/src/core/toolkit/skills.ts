import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { cp, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { skillNameSchema } from '../../shared/toolkit.js'
import { OwltoError } from '../app/errors.js'

/** Skills are folders of instructions and scripts, never whole projects. */
const MAX_FILES = 1000
const MAX_BYTES = 50 * 1024 * 1024
/** Never copied: version control, installed packages, and Finder's leftovers. */
const SKIPPED = new Set(['.git', 'node_modules', '.DS_Store'])

export type SkillInfo = { name: string; description: string }

/** The `name` and `description` in a SKILL.md's YAML frontmatter; the folder name stands in for a missing name. */
export function readSkillInfo(folder: string): SkillInfo {
  const file = join(folder, 'SKILL.md')
  if (!existsSync(file))
    throw new OwltoError('toolkit_skill_invalid', 'This folder has no SKILL.md.')
  const text = readFileSync(file, 'utf8')
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
  let front: Record<string, unknown> = {}
  if (match) {
    try {
      const parsed: unknown = parseYaml(match[1])
      if (parsed && typeof parsed === 'object') front = parsed as Record<string, unknown>
    } catch {
      throw new OwltoError(
        'toolkit_skill_invalid',
        'The frontmatter in SKILL.md is not valid YAML.'
      )
    }
  }
  const name = typeof front.name === 'string' ? front.name.trim() : basename(folder)
  if (!skillNameSchema.safeParse(name).success)
    throw new OwltoError(
      'toolkit_skill_invalid',
      'A skill name uses lowercase letters, numbers, and hyphens.'
    )
  const description =
    typeof front.description === 'string' ? front.description.trim().slice(0, 1024) : ''
  return { name, description }
}

/** Files to copy under `folder`, relative, sorted; symbolic links and skipped names are left out. */
export function skillFiles(folder: string): string[] {
  const files: string[] = []
  let bytes = 0
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      if (SKIPPED.has(entry.name)) continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile()) {
        bytes += lstatSync(path).size
        files.push(relative(folder, path).split(sep).join('/'))
        if (files.length > MAX_FILES || bytes > MAX_BYTES)
          throw new OwltoError('toolkit_skill_invalid', 'This folder is too large for a skill.')
      }
    }
  }
  walk(folder)
  return files
}

/** Copies a skill folder to `target`, replacing what was there; written beside it first. */
export async function copySkill(source: string, target: string, files?: string[]): Promise<void> {
  const list = files ?? skillFiles(source)
  const staging = `${target}.${process.pid}.tmp`
  await rm(staging, { recursive: true, force: true })
  await mkdir(staging, { recursive: true })
  for (const file of list) {
    const to = join(staging, file)
    await mkdir(dirname(to), { recursive: true })
    await cp(join(source, file), to, { preserveTimestamps: true })
  }
  await rm(target, { recursive: true, force: true })
  await mkdir(dirname(target), { recursive: true })
  await rename(staging, target)
}

/** Marks a skill folder Owlto wrote into an agent's own skills folder, so others are never touched. */
export const OWNED_MARKER = '.owlto-toolkit.json'

/**
 * Makes `parent` hold exactly the Owlto-owned copies of `wanted` (name → library folder):
 * stale owned copies go, and a folder the user put there with the same name is left alone.
 * Returns the names skipped because of such a folder.
 */
export async function syncOwnedSkills(
  parent: string,
  wanted: ReadonlyMap<string, string>
): Promise<string[]> {
  const skipped: string[] = []
  const present = existsSync(parent) ? readdirSync(parent, { withFileTypes: true }) : []
  for (const entry of present) {
    if (!entry.isDirectory() || wanted.has(entry.name)) continue
    if (existsSync(join(parent, entry.name, OWNED_MARKER)))
      await rm(join(parent, entry.name), { recursive: true, force: true })
  }
  for (const [name, source] of [...wanted].sort(([a], [b]) => a.localeCompare(b))) {
    const target = join(parent, name)
    if (existsSync(target) && !existsSync(join(target, OWNED_MARKER))) {
      skipped.push(name)
      continue
    }
    await copySkill(source, target)
    await writeFile(join(target, OWNED_MARKER), `${JSON.stringify({ owner: 'owlto' })}\n`)
  }
  return skipped
}
