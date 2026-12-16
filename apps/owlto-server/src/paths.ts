import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type { CoreHomes } from '@owlto/sdk/core/app/compose.js'

/** `~/.owlto`, the same data root the Mac app uses, so one person's layout matches. */
export function defaultDataRoot(): string {
  return join(homedir(), '.owlto')
}

/**
 * Where each kind of file goes. With the default data root, the files people open
 * themselves (projects, worktrees, notes, apps) live in `~/Owlto`, like on the Mac;
 * a custom data root keeps everything inside it.
 */
export function serverHomes(dataRoot: string): CoreHomes {
  const own = resolve(dataRoot) !== resolve(defaultDataRoot())
  const visible = (name: string, custom: string) =>
    own ? join(dataRoot, custom) : join(homedir(), 'Owlto', name)
  return {
    routerThreads: join(dataRoot, 'router-threads'),
    projects: visible('projects', 'projects'),
    workspace: visible('Workspace', 'workspace'),
    attachments: join(dataRoot, 'attachments'),
    notes: visible('Notes', 'notes'),
    miniapps: visible('Apps', 'apps'),
    worktrees: visible('worktrees', 'worktrees'),
    taskArtifacts: join(dataRoot, 'task-artifacts'),
    favicons: join(dataRoot, 'favicons'),
    memoryDreaming: join(dataRoot, 'memory-dreaming'),
    miniappAi: join(dataRoot, 'miniapp-ai'),
    threadTitles: join(dataRoot, 'thread-titles'),
    inboxRouter: join(dataRoot, 'inbox-router'),
    analyticsIdentity: join(dataRoot, 'analytics.json')
  }
}

/** The CLI's control socket: only this user can open it. */
export function controlSocketPath(dataRoot: string): string {
  return join(dataRoot, 'owlto.sock')
}

export function serverConfigPath(dataRoot: string): string {
  return join(dataRoot, 'server.json')
}
