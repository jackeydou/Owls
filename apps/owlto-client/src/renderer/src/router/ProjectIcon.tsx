import type { Project } from '@owlto/sdk/shared/app'
import { GridIcon } from '@renderer/components/ui/icons'

/**
 * A project's icon tile: its initial, an emoji, or an image. Decorative, since the
 * project's name always sits beside it. The tile picks up `--owl-c` from its row. The Apps
 * project shows a grid instead of its initial until the user picks another icon.
 */
export function ProjectIcon({
  project
}: {
  project: Pick<Project, 'name' | 'settings'> & Partial<Pick<Project, 'fixed'>>
}) {
  const icon = project.settings?.icon ?? { kind: 'letter' }
  const colored = project.settings?.color ? ' colored' : ''
  if (icon.kind === 'image')
    return (
      <b className="owlto-project-icon image" aria-hidden="true">
        <img src={icon.src} alt="" draggable={false} />
      </b>
    )
  if (icon.kind === 'emoji')
    return (
      <b className={`owlto-project-icon emoji${colored}`} aria-hidden="true">
        {icon.value}
      </b>
    )
  if (project.fixed === 'apps')
    return (
      <b className={`owlto-project-icon apps${colored}`} aria-hidden="true">
        <GridIcon size={12} />
      </b>
    )
  return (
    <b className={`owlto-project-icon${colored}`} aria-hidden="true">
      {project.name.slice(0, 1).toUpperCase()}
    </b>
  )
}
