import { effectiveTiers, type ProjectAgents } from '@owlto/sdk/shared/agents'
import type { Project } from '@owlto/sdk/shared/app'
import { Button } from '@renderer/components/ui/button'
import { Switch } from '@renderer/components/ui/switch'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TierList, TiersHeading } from './AgentTiers'
import { SettingRow } from './SettingRow'
import { useReadyAgents } from './SettingsAgents'
import { useAppStore } from './store'

/**
 * Which model tiers a project's tasks use. Off, the project follows the Agents page and
 * shows its tiers, dimmed; on, it keeps its own.
 */
export function ProjectAgentsPage({ project }: { project: Project }) {
  const { t } = useTranslation()
  const saveProject = useAppStore((s) => s.saveProject)
  const defaults = useAppStore((s) => s.settings.agentTiers)
  const ready = useReadyAgents()
  // Shown at once, so a dragged row stays where it was dropped while the save runs.
  const [agents, setAgents] = useState(project.settings.agents)
  useEffect(() => setAgents(project.settings.agents), [project.settings.agents])
  function save(next: ProjectAgents) {
    setAgents(next)
    void saveProject({
      id: project.id,
      name: project.name,
      settings: { ...project.settings, agents: next }
    })
  }
  const custom = agents.custom
  return (
    <section className="owlto-settings-section owlto-agents-page">
      <h2>{t('projectSettings.page.agents')}</h2>
      <SettingRow label={t('projectAgents.custom')} htmlFor="project-agents-custom">
        <Switch
          id="project-agents-custom"
          checked={custom}
          // Turning it on brings back its own tiers, or starts from the app's.
          onCheckedChange={(on) =>
            save(
              on
                ? {
                    custom: true,
                    tiers: effectiveTiers(agents.tiers.length ? agents.tiers : defaults)
                  }
                : { ...agents, custom: false }
            )
          }
        />
      </SettingRow>
      <TiersHeading />
      <TierList
        tiers={effectiveTiers(custom ? agents.tiers : defaults)}
        ready={ready}
        disabled={!custom}
        onChange={(tiers) => save({ custom: true, tiers })}
      />
      {custom ? null : (
        <Button
          size="custom"
          variant="link"
          className="owlto-inline-link owlto-agents-open"
          onClick={() => useAppStore.getState().showSettings('agents')}
        >
          {t('projectAgents.openAgents')}
        </Button>
      )}
    </section>
  )
}
