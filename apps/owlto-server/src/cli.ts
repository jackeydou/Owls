import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import type { AppEvent, AppSnapshot, Project, Router, ThreadItem } from '@owlto/sdk/shared/app.js'
import type { OpenArtifactsAccount } from '@owlto/sdk/shared/openartifacts.js'
import type { RemoteOverview } from '@owlto/sdk/shared/remote.js'
import { findChromium } from './browser/find-chromium.js'
import {
  type Listen,
  placementText,
  readConversation,
  say,
  type ThreadsShown,
  threadsShown,
  threadsUpdate
} from './cli-conversation.js'
import { runUpdate } from './cli-update.js'
import { readConfig, writeConfig } from './config.js'
import type { ServerStatus } from './control.js'
import { ControlClient } from './control-client.js'
import { serve } from './daemon.js'
import { resolveListen } from './listen.js'
import { controlSocketPath, defaultDataRoot } from './paths.js'
import { SERVER_VERSION } from './version.js'

const HELP = `Owlto ${SERVER_VERSION}: run Owlto on a server, and drive it from the terminal.

Usage: owlto [--data-root <path>] <command>

Server
  serve [--listen <host:port>]...   Run the server (core, Web UI, this CLI's socket)
  status                            Show whether the server runs and where
  stop                              Stop the server
  update [--check] [--beta|--stable] [--version <v>] [--no-restart]
                                    Install the newest release in place and restart the
                                    server (beta if you run a beta, else stable)
  listen [<host:port>|tailscale:<port>]...
                                    Show or set where the Web UI listens (server.json)
  web link                          Print a one-time sign-in link for the Web UI
  web sign-out                      Sign every browser out

Agents and accounts
  agents                            List coding agents and their state
  agents connect <codex|claude|cursor|antigravity>
  github login                      Sign in to GitHub (device code)
  openartifacts                     Show the OpenArtifacts connection
  openartifacts login <server>      Sign in to your OpenArtifacts server (device code)
  openartifacts key <server>        Use a publisher key, read from stdin
  openartifacts logout              Forget the OpenArtifacts connection
  relay login                       Sign in to the Owlto relay (device code)
  relay on|off                      Turn the relay connection on or off
  relay server <address>|default    Use a relay you deployed, or the Owlto relay again
  browser                           Show which Chromium Owlto's browser uses
  browser install [--with-deps]     Download Chromium through Playwright
  pair                              Show a pairing code for the iPhone or a Mac

Work
  projects                          List projects
  projects add <path>               Add a folder on this server as a project
  threads                           List threads
  threads show|hide                 Show or hide your own threads; hidden, new without a
                                    project writes in General
  new [--project <id>] <message>    Start a thread of your own with a message
  send <thread-id> <message>        Send a message to a thread
  read <thread-id>                  Print a thread
  watch                             Print app events as they happen

General
  say <message>                     Write in General; the message router picks the thread,
                                    or asks you which one
  conversation [--threads <n>]      Print General: its latest threads in time order

Anything else
  methods                           List every method the server answers
  call <method> [<json input>]      Call one method and print its JSON reply
`

type Args = { dataRoot: string; rest: string[]; listen: string[] }

function parseArgs(argv: string[]): Args {
  let dataRoot = defaultDataRoot()
  const listen: string[] = []
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--data-root') {
      const value = argv[++i]
      if (!value) throw new Error('--data-root needs a path.')
      dataRoot = resolve(value)
    } else if (arg === '--listen') {
      const value = argv[++i]
      if (!value) throw new Error('--listen needs host:port.')
      listen.push(value)
    } else rest.push(arg)
  }
  return { dataRoot, rest, listen }
}

function takeOption(rest: string[], name: string): string | null {
  const index = rest.indexOf(name)
  if (index < 0) return null
  const value = rest[index + 1]
  if (!value) throw new Error(`${name} needs a value.`)
  rest.splice(index, 2)
  return value
}

const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))

function agentLines(snapshot: AppSnapshot): string[] {
  const rows: Array<[string, { status: string; version: string | null; error: unknown }]> = [
    ['codex', snapshot.connection],
    ['claude', snapshot.claude],
    ['cursor', snapshot.cursor],
    ['antigravity', snapshot.antigravity]
  ]
  return rows.map(
    ([name, agent]) =>
      `${name.padEnd(12)} ${agent.status.padEnd(12)} ${agent.version ?? ''}${agent.error ? `  (${JSON.stringify(agent.error)})` : ''}`
  )
}

function threadLine(router: Router): string {
  const title = router.channel
    ? `(channel #${router.channel.name})`
    : router.inbox
      ? '(conversation inbox)'
      : (router.title ?? '(untitled)')
  return `${router.id}  ${router.status.padEnd(9)} ${title}`
}

function itemText(entry: ThreadItem): string | null {
  const { item } = entry
  if (item.kind === 'user') return `> ${item.text}`
  if (item.kind === 'assistant') return item.text
  if (item.kind === 'worker') return `[worker] ${item.text}`
  if (item.kind === 'notice') return `(${item.text})`
  return null
}

/** Waits until `done` says the event finished the flow, or the person presses Ctrl-C. */
function waitFor(client: ControlClient, done: (channel: string, payload: unknown) => boolean) {
  return new Promise<void>((resolveWait) => {
    const off = client.onEvent((channel, payload) => {
      if (!done(channel, payload)) return
      off()
      resolveWait()
    })
  })
}

async function withClient<T>(
  dataRoot: string,
  run: (client: ControlClient) => Promise<T>
): Promise<T> {
  const client = await ControlClient.open(controlSocketPath(dataRoot))
  try {
    return await run(client)
  } finally {
    client.close()
  }
}

async function command(args: Args): Promise<void> {
  const { dataRoot, rest } = args
  const [name, sub, ...more] = rest
  switch (name) {
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      console.log(HELP)
      return
    case '--version':
    case 'version':
      console.log(SERVER_VERSION)
      return
    case 'serve':
      await serve({ dataRoot, listen: args.listen.length ? args.listen : null })
      return
    case 'listen': {
      const entries = rest.slice(1)
      if (entries.length) {
        await resolveListen(entries)
        writeConfig(dataRoot, { ...readConfig(dataRoot), listen: entries })
        console.log('Saved. Restart the server to listen there.')
      }
      for (const entry of readConfig(dataRoot).listen) console.log(entry)
      return
    }
  }
  if (name === 'update') {
    await runUpdate(dataRoot, rest.slice(1))
    return
  }
  if (name === 'browser') {
    if (sub === 'install') {
      await installChromium(more.includes('--with-deps'))
      return
    }
    if (sub !== undefined) throw new Error('Usage: owlto browser [install [--with-deps]]')
    const path = findChromium(readConfig(dataRoot).browser.executable)
    console.log(path ?? 'No Chromium found. Run `owlto browser install`.')
    return
  }
  await withClient(dataRoot, async (client) => {
    const call = <T>(method: string, input?: unknown) => client.call<T>(method, input)
    const listen: Listen = (listener) =>
      client.onEvent((channel, payload) => {
        if (channel === 'owlto:event') listener(payload as AppEvent)
      })
    const sayAndPrint = async (text: string) => {
      await client.request({ op: 'watch' })
      const placement = await say(call, listen, text)
      const { routers } = await call<AppSnapshot>('snapshot')
      console.log(placementText(placement, routers))
    }
    switch (name) {
      case 'status': {
        const reply = await client.request({ op: 'status' })
        if (!reply.ok) throw new Error(reply.error.message)
        const status = reply.value as ServerStatus
        console.log(`Owlto ${status.version}, pid ${status.pid}`)
        console.log(`Data root: ${status.dataRoot}`)
        for (const url of status.urls) console.log(`Web UI: ${url}`)
        console.log(`Web UI tabs open: ${status.webClients}`)
        return
      }
      case 'stop':
        await client.request({ op: 'stop' })
        console.log('Stopping.')
        return
      case 'web': {
        if (sub === 'link') {
          const reply = await client.request({ op: 'web-link' })
          if (!reply.ok) throw new Error(reply.error.message)
          for (const link of reply.value as string[]) console.log(link)
          console.log('Each link works once, for ten minutes.')
          return
        }
        if (sub === 'sign-out') {
          const reply = await client.request({ op: 'web-sign-out' })
          console.log(
            reply.ok ? `Signed out ${reply.value} browser session(s).` : reply.error.message
          )
          return
        }
        throw new Error('Usage: owlto web link | owlto web sign-out')
      }
      case 'agents': {
        if (sub === 'connect') {
          const agent = more[0]
          const methods: Record<string, string> = {
            codex: 'connect',
            claude: 'connect-claude',
            cursor: 'connect-cursor',
            antigravity: 'connect-antigravity'
          }
          const method = agent ? methods[agent] : undefined
          if (!method)
            throw new Error('Usage: owlto agents connect <codex|claude|cursor|antigravity>')
          await call(method)
        }
        for (const line of agentLines(await call<AppSnapshot>('snapshot'))) console.log(line)
        return
      }
      case 'github': {
        if (sub !== 'login') throw new Error('Usage: owlto github login')
        await client.request({ op: 'watch' })
        const account = await call<AppSnapshot['github']>('github-sign-in')
        if (account.status === 'pending') {
          console.log(`Open ${account.verificationUri} and enter ${account.userCode}`)
          await waitFor(
            client,
            (channel, payload) =>
              channel === 'owlto:event' &&
              (payload as { type?: string }).type === 'github-account' &&
              (payload as { account: { status: string } }).account.status !== 'pending'
          )
        }
        const snapshot = await call<AppSnapshot>('snapshot')
        console.log(
          snapshot.github.status === 'signed-in'
            ? `Signed in to GitHub as ${snapshot.github.login}.`
            : 'GitHub sign-in did not finish.'
        )
        return
      }
      case 'openartifacts': {
        const server = more[0] ?? ''
        if (sub === 'login') {
          if (!server) throw new Error('Usage: owlto openartifacts login <server>')
          await client.request({ op: 'watch' })
          const account = await call<OpenArtifactsAccount>('openartifacts-sign-in', server)
          if (account.status === 'pending') {
            console.log(`Open ${account.verificationUri} and approve ${account.userCode}`)
            await waitFor(
              client,
              (channel, payload) =>
                channel === 'owlto:event' &&
                (payload as { type?: string }).type === 'openartifacts-account' &&
                (payload as { account: { status: string } }).account.status !== 'pending'
            )
          }
        } else if (sub === 'key') {
          if (!server) throw new Error('Usage: owlto openartifacts key <server> < key-file')
          // Read from stdin so the key stays out of the shell history and the process list.
          const chunks: Buffer[] = []
          for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
          const key = Buffer.concat(chunks).toString('utf8').trim()
          if (!key) throw new Error('Pipe the publisher key in on stdin.')
          await call('openartifacts-connect-key', { server, key })
        } else if (sub === 'logout') {
          await call('openartifacts-sign-out')
        } else if (sub !== undefined) {
          throw new Error('Usage: owlto openartifacts [login <server> | key <server> | logout]')
        }
        const snapshot = await call<AppSnapshot>('snapshot')
        const account = snapshot.openArtifacts ?? { status: 'signed-out', failure: null }
        console.log(
          account.status === 'signed-in'
            ? `Connected to OpenArtifacts at ${account.server} (${account.method === 'key' ? 'publisher key' : 'signed in'}).`
            : account.status === 'pending'
              ? 'OpenArtifacts sign-in is waiting for approval.'
              : `Not connected to OpenArtifacts${account.failure ? ` (${account.failure})` : ''}.`
        )
        return
      }
      case 'relay': {
        if (sub === 'on' || sub === 'off') {
          await call('remote-set-access', true)
          const overview = await call<RemoteOverview>('remote-set-relay', sub === 'on')
          console.log(
            `Relay: ${overview.relay.state}${overview.relay.error ? ` (${overview.relay.error})` : ''}`
          )
          return
        }
        if (sub === 'server') {
          const address = more[0]
          if (!address) throw new Error('Usage: owlto relay server <address> | default')
          const before = await call<RemoteOverview>('remote-overview')
          const overview = await call<RemoteOverview>(
            'remote-set-relay-server',
            address === 'default' ? null : address
          )
          const { server } = overview.relay
          console.log(
            `Relay server: ${server.custom ? `${server.name ?? server.url} (${server.url})` : `Owlto relay (${server.url})`}`
          )
          if (overview.relay.signInToEnable) console.log('Sign in with: owlto relay login')
          if (server.url !== before.relay.server.url && overview.clients.length)
            console.log(
              'An iPhone that connects through the old relay must pair again: once the relay is online, run owlto pair and open the invite on it.'
            )
          return
        }
        if (sub !== 'login') throw new Error('Usage: owlto relay login | on | off | server')
        await client.request({ op: 'watch' })
        const overview = await call<RemoteOverview>('remote-relay-sign-in', 'github')
        const account = overview.relay.account
        if (account.status === 'pending') {
          console.log(`Open ${account.verificationUri} and enter ${account.userCode}`)
          await waitFor(
            client,
            (channel, payload) =>
              channel === 'owlto:remote-changed' &&
              (payload as RemoteOverview).relay.account.status !== 'pending'
          )
        }
        const after = await call<RemoteOverview>('remote-overview')
        console.log(
          after.relay.account.status === 'signed-in'
            ? `Signed in to the relay as ${after.relay.account.login}.`
            : 'Relay sign-in did not finish.'
        )
        return
      }
      case 'pair': {
        await call('remote-set-access', true)
        const overview = await call<RemoteOverview>('remote-start-pairing')
        const pairing = overview.pairing
        if (!pairing) throw new Error('Pairing did not start.')
        console.log(`Pairing code: ${pairing.code} (until ${pairing.expiresAt})`)
        if (pairing.relayCode) console.log(`From another network, type: ${pairing.relayCode}`)
        if (pairing.invite) console.log(`Invite: ${pairing.invite}`)
        return
      }
      case 'projects': {
        if (sub === 'add') {
          if (!more[0]) throw new Error('Usage: owlto projects add <path>')
          const project = await call<Project>('server-add-project', { path: resolve(more[0]) })
          console.log(`Added ${project.name} (${project.id})`)
          return
        }
        const snapshot = await call<AppSnapshot>('snapshot')
        for (const project of snapshot.projects)
          console.log(`${project.id}  ${project.name}  ${project.path}`)
        return
      }
      case 'threads': {
        const snapshot = await call<AppSnapshot>('snapshot')
        if (sub !== undefined) {
          if (sub !== 'show' && sub !== 'hide') throw new Error('Usage: owlto threads [show|hide]')
          await call('settings', threadsUpdate(snapshot.settings, sub satisfies ThreadsShown))
          console.log(sub === 'hide' ? 'Threads are hidden.' : 'Threads are shown.')
          return
        }
        for (const router of snapshot.routers) console.log(threadLine(router))
        return
      }
      case 'new': {
        const words = rest.slice(1)
        const projectId = takeOption(words, '--project')
        const text = words.join(' ').trim()
        if (!text) throw new Error('Usage: owlto new [--project <id>] <message>')
        const { settings } = await call<AppSnapshot>('snapshot')
        if (!projectId && threadsShown(settings) === 'hide') {
          // With Threads hidden, a message without a project goes to General's message router.
          await sayAndPrint(text)
          return
        }
        const router = await call<Router>('router-create', { projectId, manual: true })
        await send(call, router.id, text)
        console.log(router.id)
        return
      }
      case 'send': {
        const text = more.join(' ').trim()
        if (!sub || !text) throw new Error('Usage: owlto send <thread-id> <message>')
        await send(call, sub, text)
        return
      }
      case 'read': {
        if (!sub) throw new Error('Usage: owlto read <thread-id>')
        const items = await call<ThreadItem[]>('router-items', { routerId: sub, after: 0 })
        for (const item of items) {
          const text = itemText(item)
          if (text) console.log(`${text}\n`)
        }
        return
      }
      case 'say': {
        const text = rest.slice(1).join(' ').trim()
        if (!text) throw new Error('Usage: owlto say <message>')
        await sayAndPrint(text)
        return
      }
      case 'conversation': {
        const words = rest.slice(1)
        const count = takeOption(words, '--threads')
        const limit = count === null ? undefined : Number(count)
        if (limit !== undefined && !(Number.isInteger(limit) && limit > 0))
          throw new Error('Usage: owlto conversation [--threads <n>]')
        console.log(await readConversation(call, limit))
        return
      }
      case 'watch': {
        await client.request({ op: 'watch' })
        client.onEvent((channel, payload) => console.log(JSON.stringify({ channel, payload })))
        await new Promise(() => {})
        return
      }
      case 'methods': {
        const reply = await client.request({ op: 'call', method: 'server-methods' })
        if (!reply.ok) throw new Error(reply.error.message)
        for (const method of reply.value as string[]) console.log(method)
        return
      }
      case 'call': {
        if (!sub) throw new Error('Usage: owlto call <method> [<json input>]')
        const input = more.length ? JSON.parse(more.join(' ')) : undefined
        print(await client.request({ op: 'call', method: sub, input }))
        return
      }
      default:
        throw new Error(`Unknown command "${name}". Run \`owlto help\`.`)
    }
  })
}

function send(
  call: <T>(method: string, input?: unknown) => Promise<T>,
  routerId: string,
  text: string
) {
  return call('router-send', {
    routerId,
    commandId: randomUUID(),
    text,
    attachments: [],
    cardIds: []
  })
}

/** Playwright's own installer, for the playwright-core version the browser host uses. */
function installChromium(withDeps: boolean): Promise<void> {
  const cli = join(
    dirname(createRequire(import.meta.url).resolve('playwright-core/package.json')),
    'cli.js'
  )
  const args = [cli, 'install', ...(withDeps ? ['--with-deps'] : []), 'chromium']
  return new Promise((resolveInstall, reject) => {
    const child = spawn(process.execPath, args, { stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', (code) =>
      code === 0
        ? resolveInstall()
        : reject(new Error(`The Chromium install failed (exit ${code}).`))
    )
  })
}

export async function main(argv: string[]): Promise<void> {
  try {
    await command(parseArgs(argv))
  } catch (error) {
    console.error(`owlto: ${(error as Error).message}`)
    process.exitCode = 1
  }
}
