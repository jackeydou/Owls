import { fullOrder } from '../../shared/agents.js'
import type { Project, SessionItem } from '../../shared/app.js'
import type { PeerAskStatus, PeerEnvelope, PeerItem, PeerPermission } from '../../shared/peers.js'
import { OwltoError } from '../app/errors.js'
import { parseGitHubRemote } from '../github/pull-requests.js'

/** Asks still waiting for an answer, checked again after every reconnect. */
export const OPEN_OUT: readonly PeerAskStatus[] = ['sent', 'delivered', 'approval', 'running']

/** What cross-device collaboration needs to read this Mac's projects. */
export type PeerProjects = {
  projects(): Project[]
  projectRemoteUrl(project: Project): Promise<string | null>
}
export type PeerProjectSummary = {
  id: string
  name: string
  description: string
  repository: string | null
}

/** The thread item that shows one message, ask, or reply between this Mac and another. */
export function peerItem(
  id: string,
  text: string,
  link: { deviceId: string; name: string },
  direction: PeerItem['direction'],
  kind: PeerItem['kind'],
  askId: string | null,
  status: string | null
): SessionItem {
  return {
    id,
    kind: 'peer',
    status: 'completed',
    text,
    detail: '',
    turnId: null,
    peer: { deviceId: link.deviceId, name: link.name, direction, kind, askId, status }
  }
}

/** An answer to an ask this Mac received, from the thread that shows the ask. */
export function replyEnvelope(
  now: Date,
  ask: { id: string; routerId: string },
  status: 'progress' | 'done' | 'declined' | 'failed',
  text: string
): PeerEnvelope {
  return {
    kind: 'reply',
    id: crypto.randomUUID(),
    at: now.toISOString(),
    thread: ask.routerId,
    askId: ask.id,
    status,
    text
  }
}

/** The project list another Mac may read: names and descriptions only. */
export function peerProjectList(router: PeerProjects | null): PeerProjectSummary[] {
  return (router?.projects() ?? [])
    .map((project) => ({
      id: project.id,
      name: project.name,
      description: project.settings.description,
      repository: null
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

/** One project's settings, without its path or the user's instructions. */
export async function peerProjectDetail(
  router: PeerProjects | null,
  projectId: string
): Promise<unknown> {
  const project = router?.projects().find((p) => p.id === projectId)
  if (!router || !project)
    throw new OwltoError('request_unavailable', 'No such project on this Mac.')
  const url = await router.projectRemoteUrl(project).catch(() => null)
  const repo = url ? parseGitHubRemote(url) : null
  return {
    id: project.id,
    name: project.name,
    description: project.settings.description,
    repository: repo ? `${repo.owner}/${repo.name}` : null,
    baseBranch: project.settings.git.baseBranch,
    // Null when the project follows that Mac's app-wide agent settings.
    agents: project.settings.agents.custom
      ? fullOrder(project.settings.agents.order)
          .filter((a) => a.on)
          .map((a) => ({ id: a.id, ...project.settings.agents.picks[a.id] }))
      : null
  }
}

/** How the Router's context describes what a linked Mac lets it do. */
export function permissionText(permission: Exclude<PeerPermission, 'off'>): string {
  return permission === 'projects'
    ? 'lets you read its project list and send messages'
    : 'lets you read its project list, send messages, and ask_peer'
}
