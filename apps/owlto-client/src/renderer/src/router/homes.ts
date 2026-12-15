import { WORKSPACE_ID, workerHome } from '@owlto/sdk/shared/workspace'
import { useMemo } from 'react'
import { useAppStore } from '../app/store'
import { useWorkspaceStore } from '../app/workspace'
import { useViewingRemote } from '../remote/viewing'
import { useRouterStore } from './store'

/**
 * Where each worker counts in the Projects list and on the map (`workerHome`):
 * its project, the workspace project holding its files, or the Workspace. The Workspace
 * folder is this Mac's, so another device's workers count by project alone.
 */
export function useWorkerHomes(): ReadonlyMap<string, string> {
  const workers = useRouterStore((s) => s.workers)
  const projects = useAppStore((s) => s.projects)
  const localRoot = useWorkspaceStore((s) => s.listing?.root ?? null)
  const root = useViewingRemote() ? null : localRoot
  return useMemo(
    () => new Map(workers.map((w) => [w.id, workerHome(w, projects, root)])),
    [workers, projects, root]
  )
}

/** The map and list id a thread belongs to: its default project, else the Workspace. */
export const threadHome = (projectId: string | null): string => projectId ?? WORKSPACE_ID
