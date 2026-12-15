import { execFile } from 'node:child_process'
import { isIP } from 'node:net'
import { promisify } from 'node:util'

export type ListenAddress = { host: string; port: number }

const run = promisify(execFile)

/** Loopback, for SSH tunnels. */
function loopback(host: string): boolean {
  return host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host)
}

/** Tailscale's address ranges: 100.64.0.0/10 and fd7a:115c:a1e0::/48. */
export function tailscaleAddress(host: string): boolean {
  const v4 = /^100\.(\d+)\.\d+\.\d+$/.exec(host)
  if (v4) {
    const second = Number(v4[1])
    return second >= 64 && second <= 127
  }
  return host.toLowerCase().startsWith('fd7a:115c:a1e0:')
}

/**
 * Only addresses that the open internet cannot reach: the Web UI has no TLS of its own
 * and is meant for SSH tunnels and Tailscale, which encrypt the link themselves.
 */
export function privateListenHost(host: string): boolean {
  return isIP(host) !== 0 && (loopback(host) || tailscaleAddress(host))
}

function splitEntry(entry: string): { host: string; port: number } {
  const match = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(entry.trim())
  const port = match ? Number(match[2]) : Number.NaN
  if (!match || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`"${entry}" is not host:port.`)
  }
  return { host: match[1], port }
}

async function tailscaleIps(): Promise<string[]> {
  try {
    const { stdout } = await run('tailscale', ['ip'], { timeout: 5000 })
    return stdout.split(/\s+/).filter((ip) => ip && tailscaleAddress(ip))
  } catch {
    throw new Error('Could not read Tailscale addresses: is `tailscale` installed and up?')
  }
}

/** Turns `server.json` entries into addresses, refusing any public one. */
export async function resolveListen(entries: string[]): Promise<ListenAddress[]> {
  const addresses: ListenAddress[] = []
  for (const entry of entries) {
    const { host, port } = splitEntry(entry)
    if (host === 'tailscale') {
      for (const ip of await tailscaleIps()) addresses.push({ host: ip, port })
      continue
    }
    if (!privateListenHost(host)) {
      throw new Error(
        `${host} is not a loopback or Tailscale address. The Web UI is reachable only through an SSH tunnel or Tailscale.`
      )
    }
    addresses.push({ host, port })
  }
  return addresses
}

export function addressUrl({ host, port }: ListenAddress): string {
  return `http://${isIP(host) === 6 ? `[${host}]` : host}:${port}`
}
