import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { cipher, memoryRouterStore } from '../fixtures/router-store.mjs'

const require = createRequire(import.meta.url)
const {
  joinCommandLine,
  OWNED_MARKER,
  parseMcpJson,
  splitCommandLine,
  Toolkit
} = require('../../out/main/app/runtime.js')

test('command lines split and join back to the same words', () => {
  assert.deepEqual(splitCommandLine(`npx -y "@scope/server" --dir 'My Files' a\\ b ""`), [
    'npx',
    '-y',
    '@scope/server',
    '--dir',
    'My Files',
    'a b',
    ''
  ])
  for (const words of [['node', 'server.js'], ['run', "it's", 'a b', ''], ['--flag=x,y']])
    assert.deepEqual(splitCommandLine(joinCommandLine(words)), words)
})

test('MCP JSON reads mcpServers maps from other apps, sorted, with secrets split out', () => {
  const servers = parseMcpJson(
    JSON.stringify({
      mcpServers: {
        web: { url: 'https://example.test/mcp', headers: { Authorization: 'Bearer t' } },
        files: { command: 'npx', args: ['-y', 'files'], env: { TOKEN: 's' } },
        'bad name!': { command: 'x' },
        broken: { url: 'ftp://nope' }
      }
    })
  )
  assert.deepEqual(servers, [
    {
      name: 'files',
      server: { type: 'stdio', command: 'npx', args: ['-y', 'files'], env: ['TOKEN'] },
      secrets: { TOKEN: 's' }
    },
    {
      name: 'web',
      server: { type: 'http', url: 'https://example.test/mcp', headers: ['Authorization'] },
      secrets: { Authorization: 'Bearer t' }
    }
  ])
  assert.throws(() => parseMcpJson('{'), { code: 'toolkit_json_invalid' })
  assert.throws(() => parseMcpJson('{"mcpServers":{}}'), { code: 'toolkit_json_invalid' })
})

/** A Toolkit over temp folders, with Claude Code and Grok Build connected. */
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'owlto-toolkit-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  let settings = {
    connectedAgents: ['claude-code', 'cursor'],
    toolkit: { skills: [], mcp: [] }
  }
  const store = {
    settings: () => settings,
    saveSettings: (next) => {
      settings = next
      return next
    }
  }
  const home = join(root, 'home')
  const builtins = []
  const toolkit = new Toolkit(
    store,
    memoryRouterStore(),
    cipher,
    {
      library: join(root, 'library'),
      builtins: join(root, 'builtins'),
      kits: join(root, 'kits'),
      home: () => home
    },
    () => builtins,
    ['owlto-flows']
  )
  const skill = (name, body = 'Do the thing.') => {
    const folder = join(root, 'src', name)
    mkdirSync(join(folder, '.git'), { recursive: true })
    writeFileSync(join(folder, '.git', 'HEAD'), 'ref')
    writeFileSync(
      join(folder, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${name} helper\n---\n${body}\n`
    )
    return folder
  }
  return { root, home, toolkit, skill, builtins, settings: () => settings }
}

test('an added skill reaches each targeted agent: kit for Claude, home copy for Grok', async (t) => {
  const { root, home, toolkit, skill, settings } = setup(t)
  await toolkit.addSkill(skill('review-pr'))
  const [item] = settings().toolkit.skills
  assert.equal(item.name, 'review-pr')
  assert.equal(item.description, 'review-pr helper')
  assert.equal(item.agents, 'all')
  assert.equal(existsSync(join(root, 'library', 'review-pr', '.git')), false)
  await assert.rejects(toolkit.addSkill(skill('review-pr')), { code: 'toolkit_name_taken' })

  const claude = await toolkit.forAgent('claude-code')
  assert.equal(claude.plugin, join(root, 'kits', 'claude-code'))
  assert.equal(claude.skillsRoot, join(root, 'kits', 'claude-code', 'skills'))
  assert.match(readFileSync(join(claude.skillsRoot, 'review-pr', 'SKILL.md'), 'utf8'), /Do the/)
  assert.equal(
    JSON.parse(readFileSync(join(claude.plugin, '.claude-plugin', 'plugin.json'))).name,
    'owlto'
  )
  // Grok Build is connected, so it gets a marked copy; Antigravity is not, so it gets none.
  assert.ok(existsSync(join(home, '.grok', 'skills', 'review-pr', OWNED_MARKER)))
  assert.equal(existsSync(join(home, '.gemini')), false)
  assert.equal((await toolkit.forAgent('cursor')).plugin, null)

  // A user's own folder with the same name is never replaced or removed.
  mkdirSync(join(home, '.grok', 'skills', 'mine'), { recursive: true })
  await toolkit.setAgents({ kind: 'skill', id: item.id, agents: ['codex'] })
  await toolkit.rebuild()
  assert.equal((await toolkit.forAgent('claude-code')).plugin, null)
  assert.ok((await toolkit.forAgent('codex')).skillsRoot)
  assert.equal(existsSync(join(home, '.grok', 'skills', 'review-pr')), false)
  assert.ok(existsSync(join(home, '.grok', 'skills', 'mine')))

  await toolkit.remove({ kind: 'skill', id: item.id })
  await toolkit.rebuild()
  assert.equal(existsSync(join(root, 'library', 'review-pr')), false)
  assert.equal((await toolkit.forAgent('codex')).plugin, null)
})

test('MCP servers go only to their agents, with secrets filled in from the keychain', async (t) => {
  const { toolkit, settings } = setup(t)
  await toolkit.saveMcp({
    id: null,
    name: 'files',
    server: { type: 'stdio', command: 'npx', args: ['-y', 'files'], env: ['TOKEN'] },
    secrets: { TOKEN: 'secret-1' },
    agents: ['codex']
  })
  const [item] = settings().toolkit.mcp
  assert.equal(JSON.stringify(settings()).includes('secret-1'), false)
  assert.deepEqual((await toolkit.forAgent('codex')).mcp, [
    {
      name: 'files',
      type: 'stdio',
      command: 'npx',
      args: ['-y', 'files'],
      env: { TOKEN: 'secret-1' }
    }
  ])
  assert.deepEqual((await toolkit.forAgent('claude-code')).mcp, [])

  // An edit that leaves the value out keeps the saved one.
  await toolkit.saveMcp({
    id: item.id,
    name: 'files',
    server: { type: 'stdio', command: 'npx', args: ['files'], env: ['TOKEN'] },
    secrets: { TOKEN: null },
    agents: 'all'
  })
  assert.equal((await toolkit.forAgent('claude-code')).mcp[0].env.TOKEN, 'secret-1')

  await assert.rejects(
    toolkit.saveMcp({
      id: null,
      name: 'owlto',
      server: { type: 'http', url: 'https://example.test', headers: [] },
      secrets: {},
      agents: 'all'
    }),
    { code: 'toolkit_name_taken' }
  )
  await toolkit.importMcpJson({
    json: JSON.stringify({
      mcpServers: { files: { command: 'x' }, web: { url: 'https://w.test' } }
    }),
    agents: 'all'
  })
  assert.deepEqual(
    settings().toolkit.mcp.map((m) => m.name),
    ['files', 'web']
  )
  await toolkit.remove({ kind: 'mcp', id: item.id })
  assert.deepEqual(
    (await toolkit.forAgent('codex')).mcp.map((m) => m.name),
    ['web']
  )
})

test('a built-in skill reaches every agent while it is given, and leaves with it', async (t) => {
  const { root, home, toolkit, skill, builtins } = setup(t)
  await assert.rejects(toolkit.addSkill(skill('owlto-flows')), { code: 'toolkit_name_taken' })
  builtins.push({
    name: 'owlto-flows',
    files: { 'SKILL.md': '---\nname: owlto-flows\n---\nFlows.\n' }
  })
  await toolkit.rebuild()
  for (const provider of ['claude-code', 'codex']) {
    const kit = await toolkit.forAgent(provider)
    assert.match(readFileSync(join(kit.skillsRoot, 'owlto-flows', 'SKILL.md'), 'utf8'), /Flows/)
  }
  // Connected Grok Build gets a marked copy; Antigravity, never connected, gets none.
  assert.ok(existsSync(join(home, '.grok', 'skills', 'owlto-flows', OWNED_MARKER)))
  assert.equal(existsSync(join(home, '.gemini')), false)

  builtins.length = 0
  await toolkit.rebuild()
  assert.equal((await toolkit.forAgent('claude-code')).plugin, null)
  assert.equal(existsSync(join(home, '.grok', 'skills', 'owlto-flows')), false)
  assert.equal(existsSync(join(root, 'builtins', 'owlto-flows')), false)
})
