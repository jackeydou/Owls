import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { MiniappSkillInstaller } = require('../../out/main/app/runtime.js')

const RESOURCES = resolve(dirname(fileURLToPath(import.meta.url)), '../../resources')

/** The dev esbuild binary, as Owlto finds it when it is not packaged. */
function esbuildBinary() {
  const esbuildDir = dirname(require.resolve('esbuild/package.json'))
  return require.resolve(`@esbuild/${process.platform}-${process.arch}/bin/esbuild`, {
    paths: [esbuildDir]
  })
}

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'owlto-skill-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  mkdirSync(home)
  let apps = join(root, "Owlto's Apps")
  const installer = new MiniappSkillInstaller({
    home: () => home,
    appsFolder: () => apps,
    esbuild: esbuildBinary,
    skillFile: join(RESOURCES, 'miniapp-skill', 'SKILL.md'),
    templateDir: join(RESOURCES, 'miniapp-template')
  })
  return {
    home,
    installer,
    apps: () => apps,
    moveApps: (next) => {
      apps = join(root, next)
    }
  }
}

const sh = (script, args) => spawnSync('sh', [script, ...args], { encoding: 'utf8' })

test('the skill lists one folder per skills directory, none installed at first', (t) => {
  const { installer } = setup(t)
  assert.deepEqual(installer.targets(), [
    {
      id: 'claude',
      agents: ['claude-code'],
      folder: '~/.claude/skills/owlto-mini-app',
      state: 'missing'
    },
    {
      id: 'agents',
      agents: ['codex', 'cursor'],
      folder: '~/.agents/skills/owlto-mini-app',
      state: 'missing'
    },
    {
      id: 'gemini',
      agents: ['antigravity'],
      folder: '~/.gemini/config/skills/owlto-mini-app',
      state: 'missing'
    }
  ])
})

test('an installed skill names this Mac and its scripts make and build an app', async (t) => {
  const { home, installer, apps } = setup(t)
  const targets = await installer.install('claude')
  assert.equal(targets.find((target) => target.id === 'claude').state, 'current')
  assert.equal(targets.find((target) => target.id === 'agents').state, 'missing')

  const dir = join(home, '.claude', 'skills', 'owlto-mini-app')
  const skill = readFileSync(join(dir, 'SKILL.md'), 'utf8')
  assert.match(skill, /^---\nname: owlto-mini-app\n/)
  assert.ok(!skill.includes('<!-- owlto:this-mac -->'))
  assert.ok(skill.includes(`- Apps folder: \`${apps()}\``))
  assert.ok(existsSync(join(dir, 'template', 'src', 'main.tsx')))
  assert.equal(statSync(join(dir, 'scripts', 'check-build.sh')).mode & 0o111, 0o111)

  const made = sh(join(dir, 'scripts', 'new-app.sh'), ['demo-app', 'Demo "App" \\ 演示'])
  assert.equal(made.status, 0, made.stderr)
  const manifest = JSON.parse(readFileSync(join(apps(), 'demo-app', 'owlto.app.json'), 'utf8'))
  assert.deepEqual(manifest, {
    name: 'Demo "App" \\ 演示',
    permissions: [],
    surfaces: { window: {} }
  })
  assert.equal(sh(join(dir, 'scripts', 'new-app.sh'), ['demo-app', 'Again']).status, 1)
  assert.equal(sh(join(dir, 'scripts', 'new-app.sh'), ['Bad_Id', 'Bad']).status, 2)

  // Images are inlined, and React and the SDK stay external.
  const app = join(apps(), 'demo-app')
  writeFileSync(join(app, 'src', 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  writeFileSync(
    join(app, 'src', 'App.tsx'),
    "import { owlto } from '@owlto/app'\nimport logo from './logo.svg'\nexport function App() {\n  return <img src={logo} alt={owlto.locale()} />\n}\n"
  )
  const built = sh(join(dir, 'scripts', 'check-build.sh'), ['demo-app'])
  assert.equal(built.status, 0, built.stderr)
  assert.match(built.stdout, /ok: demo-app builds/)
  assert.ok(!existsSync(join(app, '.owlto')), 'the check writes nothing into the app')

  writeFileSync(join(app, 'src', 'App.tsx'), "import confetti from 'canvas-confetti'\nconfetti()\n")
  const broken = sh(join(dir, 'scripts', 'check-build.sh'), ['demo-app'])
  assert.equal(broken.status, 1)
  assert.match(broken.stderr, /canvas-confetti/)
})

test('moving the Apps folder makes an installed skill outdated until it is installed again', async (t) => {
  const { installer, moveApps } = setup(t)
  await installer.install('gemini')
  moveApps('Elsewhere')
  assert.equal(installer.targets().find((target) => target.id === 'gemini').state, 'outdated')
  await installer.install('gemini')
  assert.equal(installer.targets().find((target) => target.id === 'gemini').state, 'current')
  await installer.remove('gemini')
  assert.equal(installer.targets().find((target) => target.id === 'gemini').state, 'missing')
})

test('a skill of the same name Owlto did not write is never replaced or removed', async (t) => {
  const { home, installer } = setup(t)
  const dir = join(home, '.agents', 'skills', 'owlto-mini-app')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'SKILL.md'), 'mine')
  assert.equal(installer.targets().find((target) => target.id === 'agents').state, 'foreign')
  await assert.rejects(installer.install('agents'), /did not install/)
  await assert.rejects(installer.remove('agents'), /did not install/)
  assert.equal(readFileSync(join(dir, 'SKILL.md'), 'utf8'), 'mine')
  assert.deepEqual(
    execFileSync('ls', ['-A', join(home, '.agents', 'skills')], { encoding: 'utf8' }).trim(),
    'owlto-mini-app'
  )
})
