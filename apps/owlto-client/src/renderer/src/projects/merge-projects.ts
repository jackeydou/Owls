import type { Project } from '@owlto/sdk/shared/app'
import type { ProjectGroup } from '../router/project-groups'

/** One device's copy of a project; `project` null is that device's Workspace. */
export type ProjectPlace = { group: ProjectGroup; project: Project | null }

/** A project as the user thinks of it: its copies on every device that has it. */
export type MergedProject = { key: string; places: ProjectPlace[] }

/**
 * What makes two devices' projects the same one. Projects are stored per device, so there is
 * no shared id: the Workspace and the Apps project match by kind, the rest by name, which
 * Owlto takes from the folder unless the user renamed it.
 */
export function projectKey(project: Project | null): string {
  if (!project) return 'workspace'
  if (project.fixed) return `fixed:${project.fixed}`
  return `name:${project.name.trim().toLocaleLowerCase()}`
}

/**
 * Folds per-device groups into one entry a project: the Workspace first, then the rest in the
 * order they first appear, so the viewed device's order leads. Copies keep the groups' order.
 */
export function mergeByProject(groups: readonly ProjectGroup[]): MergedProject[] {
  const merged = new Map<string, MergedProject>()
  const add = (group: ProjectGroup, project: Project | null) => {
    const key = projectKey(project)
    const entry = merged.get(key)
    if (entry) entry.places.push({ group, project })
    else merged.set(key, { key, places: [{ group, project }] })
  }
  for (const group of groups) add(group, null)
  for (const group of groups) for (const project of group.projects) add(group, project)
  return [...merged.values()]
}
