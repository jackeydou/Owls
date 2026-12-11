import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { chmod, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import type { AgentProvider } from '../../shared/agents.js'
import type {
  MiniappSkillState,
  MiniappSkillTarget,
  MiniappSkillTargetId
} from '../../shared/miniapps.js'
import { miniappBuildArgs } from './builder.js'

/**
 * Installs the mini app skill (`resources/miniapp-skill/SKILL.md`) for coding agents the user
 * runs outside Owlto. Those agents have no `app_*` tools, so each copy also carries the
 * scaffold and two scripts that stand in for them, with this Mac's Apps folder and Owlto's
 * esbuild written in. Only the user starts an install, from the Mini apps tab.
 */

/** The skill's folder name, and the `name` in its frontmatter. */
export const MINIAPP_SKILL_NAME = 'owlto-mini-app'

/** Where the bundled SKILL.md carries the section about this Mac. */
const THIS_MAC_MARKER = '<!-- owlto:this-mac -->'

/** Marks a copy Owlto wrote; its digest says which version of the files it holds. */
const OWNER_FILE = '.owlto-skill.json'

/**
 * The user-level skills folders, checked against each agent's docs (2026-12): Claude Code
 * reads `~/.claude/skills`; Codex reads `~/.agents/skills`, which Cursor's agents window and
 * CLI both read too; Antigravity's app, CLI, and IDE read `~/.gemini/config/skills`.
 */
const TARGETS: ReadonlyArray<{
  id: MiniappSkillTargetId
  agents: AgentProvider[]
  parent: string[]
}> = [
  { id: 'claude', agents: ['claude-code'], parent: ['.claude', 'skills'] },
  { id: 'agents', agents: ['codex', 'cursor'], parent: ['.agents', 'skills'] },
  { id: 'gemini', agents: ['antigravity'], parent: ['.gemini', 'config', 'skills'] }
]

type SkillFile = { path: string; content: Buffer; executable: boolean }

export type MiniappSkillSources = {
  /** The user's home folder. */
  home: () => string
  /** The Apps folder, read on each use: the user can move it. */
  appsFolder: () => string
  /** Owlto's esbuild binary. */
  esbuild: () => string
  /** The bundled SKILL.md. */
  skillFile: string
  /** The scaffold `app_create` copies. */
  templateDir: string
}

/** Quotes `value` as one word for POSIX sh. */
function shellWord(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`
}

/** Every file under `folder`, relative with `/`, sorted. */
function filesUnder(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort()
}

const APP_ID_CHECK = `if [ "\${#id}" -gt 64 ] || ! printf '%s\\n' "$id" | grep -Eq '^[a-z0-9]+(-[a-z0-9]+)*$'; then`

/** `scripts/new-app.sh`: what `app_create` does, for agents outside Owlto. */
function newAppScript(appsFolder: string): string {
  return `#!/bin/sh
# Written by Owlto when the owlto-mini-app skill was installed.
# Makes a new mini app from the scaffold, as Owlto's app_create tool does.
# Usage: new-app.sh <app id> "<name>"
set -eu
apps=${shellWord(appsFolder)}
skill=$(cd "$(dirname "$0")/.." && pwd)
id="\${1:-}"
name="\${2:-}"
${APP_ID_CHECK}
  echo 'Usage: new-app.sh <app id> "<name>". The id is lowercase letters and digits in words joined by hyphens, at most 64 characters.' >&2
  exit 2
fi
if [ -z "$name" ]; then
  echo 'Give the app a name: new-app.sh <app id> "<name>".' >&2
  exit 2
fi
if [ -e "$apps/$id" ]; then
  echo "An app with the id \\"$id\\" already exists in $apps. Change it in place, or pick another id." >&2
  exit 1
fi
mkdir -p "$apps"
cp -R "$skill/template" "$apps/$id"
escaped=$(printf '%s' "$name" | sed 's/\\\\/\\\\\\\\/g; s/"/\\\\"/g')
printf '{\\n  "name": "%s",\\n  "permissions": [],\\n  "surfaces": {\\n    "window": {}\\n  }\\n}\\n' "$escaped" > "$apps/$id/owlto.app.json"
echo "Created $apps/$id:"
(cd "$apps/$id" && find . -type f | sed 's|^\\./||' | sort)
`
}

/** `scripts/check-build.sh`: what `app_build` checks, without touching the app's folder. */
function checkBuildScript(appsFolder: string, esbuild: string): string {
  const outfile = '\u0000outfile'
  const args = miniappBuildArgs(outfile)
    .map((arg) => (arg.includes(outfile) ? '"--outfile=$out/bundle.js"' : shellWord(arg)))
    .join(' \\\n  ')
  return `#!/bin/sh
# Written by Owlto when the owlto-mini-app skill was installed.
# Builds a mini app with Owlto's own esbuild and settings, into a temporary folder, to check
# it builds. Owlto builds it again each time it opens the app.
# Usage: check-build.sh <app id>
set -eu
apps=${shellWord(appsFolder)}
esbuild=${shellWord(esbuild)}
id="\${1:-}"
${APP_ID_CHECK}
  echo 'Usage: check-build.sh <app id>' >&2
  exit 2
fi
if [ ! -f "$apps/$id/owlto.app.json" ]; then
  echo "There is no mini app \\"$id\\" in $apps: owlto.app.json is missing." >&2
  exit 1
fi
if [ ! -x "$esbuild" ]; then
  echo "Owlto's esbuild is not at $esbuild. Ask the user to install the skill again from Owlto." >&2
  exit 1
fi
out=$(mktemp -d "\${TMPDIR:-/tmp}/owlto-check.XXXXXX")
trap 'rm -rf "$out"' EXIT
cd "$apps/$id"
if "$esbuild" ${args}; then
  echo "ok: $id builds. Owlto checks owlto.app.json when it opens the app."
else
  echo "failed: fix the errors above and run this again." >&2
  exit 1
fi
`
}

/** The section the bundled SKILL.md leaves for this Mac. */
function thisMacSection(skillDir: string, appsFolder: string): string {
  return [
    '## On this Mac',
    '',
    'Owlto wrote this section when the user installed the skill.',
    '',
    `- Apps folder: \`${appsFolder}\` (each app is a folder here; it may not exist until the first app).`,
    `- Make an app: \`sh ${shellWord(join(skillDir, 'scripts', 'new-app.sh'))} <app id> "<name>"\``,
    `- Check a build: \`sh ${shellWord(join(skillDir, 'scripts', 'check-build.sh'))} <app id>\``,
    `- The scaffold new-app.sh copies is in \`${join(skillDir, 'template')}\`.`,
    '',
    'If the Apps folder or a script is not where this says, the user moved their Apps folder or',
    'Owlto: ask them to install the skill again from Owlto.'
  ].join('\n')
}

/** The files of one copy of the skill, sorted by path, without the owner file. */
function skillFiles(sources: MiniappSkillSources, skillDir: string): SkillFile[] {
  const appsFolder = sources.appsFolder()
  const skill = readFileSync(sources.skillFile, 'utf8')
  if (!skill.includes(THIS_MAC_MARKER))
    throw new Error(`The bundled SKILL.md lost its ${THIS_MAC_MARKER} marker.`)
  const text = (path: string, content: string, executable = false): SkillFile => ({
    path,
    content: Buffer.from(content, 'utf8'),
    executable
  })
  return [
    text('SKILL.md', skill.replace(THIS_MAC_MARKER, thisMacSection(skillDir, appsFolder))),
    text('scripts/check-build.sh', checkBuildScript(appsFolder, sources.esbuild()), true),
    text('scripts/new-app.sh', newAppScript(appsFolder), true),
    ...filesUnder(sources.templateDir).map((path) => ({
      path: `template/${path}`,
      content: readFileSync(join(sources.templateDir, path)),
      executable: false
    }))
  ].sort((a, b) => a.path.localeCompare(b.path))
}

function digest(files: SkillFile[]): string {
  const hash = createHash('sha256')
  for (const file of files) {
    hash.update(`${file.path}\n${file.executable ? 'x' : '-'}\n${file.content.length}\n`)
    hash.update(file.content)
  }
  return hash.digest('hex')
}

/** The digest in a folder's owner file, or null when Owlto did not write the folder. */
function ownedDigest(skillDir: string): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(skillDir, OWNER_FILE), 'utf8'))
    if (!parsed || typeof parsed !== 'object') return null
    const { writer, digest } = parsed as Record<string, unknown>
    return writer === 'Owlto' && typeof digest === 'string' ? digest : null
  } catch {
    return null
  }
}

export class MiniappSkillInstaller {
  constructor(private readonly sources: MiniappSkillSources) {}

  private dir(id: MiniappSkillTargetId): string {
    const target = TARGETS.find((candidate) => candidate.id === id)
    if (!target) throw new Error(`Unknown skill target "${id}".`)
    return join(this.sources.home(), ...target.parent, MINIAPP_SKILL_NAME)
  }

  private state(id: MiniappSkillTargetId): MiniappSkillState {
    const dir = this.dir(id)
    if (!existsSync(dir)) return 'missing'
    const owned = ownedDigest(dir)
    if (owned === null) return 'foreign'
    return owned === digest(skillFiles(this.sources, dir)) ? 'current' : 'outdated'
  }

  targets(): MiniappSkillTarget[] {
    const home = this.sources.home()
    return TARGETS.map((target) => {
      const dir = this.dir(target.id)
      return {
        id: target.id,
        agents: [...target.agents],
        folder: `~/${relative(home, dir).split(sep).join('/')}`,
        state: this.state(target.id)
      }
    })
  }

  /**
   * Writes the skill beside the target folder, then swaps it in, so an agent never reads a
   * half-written copy. Refuses a folder of the same name Owlto did not write.
   */
  async install(id: MiniappSkillTargetId): Promise<MiniappSkillTarget[]> {
    const dir = this.dir(id)
    if (this.state(id) === 'foreign') throw new Error(this.foreign(dir))
    const files = skillFiles(this.sources, dir)
    const staging = `${dir}.owlto-${randomUUID()}`
    try {
      for (const file of files) {
        const path = join(staging, ...file.path.split('/'))
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, file.content)
        if (file.executable) await chmod(path, 0o755)
      }
      const owner = { writer: 'Owlto', skill: MINIAPP_SKILL_NAME, digest: digest(files) }
      await writeFile(join(staging, OWNER_FILE), `${JSON.stringify(owner, null, 2)}\n`)
      await rm(dir, { recursive: true, force: true })
      await rename(staging, dir)
    } finally {
      await rm(staging, { recursive: true, force: true })
    }
    return this.targets()
  }

  /** Removes a copy Owlto wrote; leaves anything else alone. */
  async remove(id: MiniappSkillTargetId): Promise<MiniappSkillTarget[]> {
    const dir = this.dir(id)
    const state = this.state(id)
    if (state === 'foreign') throw new Error(this.foreign(dir))
    if (state !== 'missing') await rm(dir, { recursive: true, force: true })
    return this.targets()
  }

  private foreign(dir: string): string {
    return `${dir} holds a skill Owlto did not install, so Owlto leaves it alone. Move or delete it yourself to install Owlto's.`
  }
}
