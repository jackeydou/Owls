import { useEffect, useState } from 'react'
import type { MenuCommand } from '../../../shared/menu'
import { NewProjectDialog, type NewProjectSource } from '../router/AddProjectMenu'
import { useUpdateNoticeStore } from '../updates/notice-store'
import { useAppStore } from './store'

function run(command: MenuCommand, openProjectForm: (source: NewProjectSource) => void) {
  const app = useAppStore.getState()
  // Settings' navigation is its only way between tabs, so the sidebars stay as they are there.
  const inSettings = app.view === 'settings'
  switch (command) {
    case 'new-thread':
      return app.newThread()
    case 'new-project':
      return openProjectForm('quick')
    case 'clone-project':
      return openProjectForm('github')
    case 'open-folder':
      return void app.pickProject()
    case 'settings':
      return app.showSettings()
    case 'updates':
      // A small notice follows the check in place; Settings → General → Updates keeps the full page.
      return void useUpdateNoticeStore.getState().check()
    case 'toggle-sidebar':
      return inSettings ? undefined : app.toggleSidebar()
    case 'toggle-projects':
      return inSettings ? undefined : app.toggleProjects()
    case 'toggle-overview':
      return app.view === 'map' ? app.showChat() : app.showMap()
    case 'toggle-cards':
      if (!app.settings.features.notes) return undefined
      return app.view === 'cards' ? app.showChat() : app.showCards()
    case 'pull-requests':
      return app.settings.pullRequestsVisible ? app.showPullRequests() : undefined
  }
}

/** Carries out the commands chosen in the native application menu. */
export function MenuCommands() {
  const [source, setSource] = useState<NewProjectSource | null>(null)
  useEffect(() => window.owlto.onMenuCommand((command) => run(command, setSource)), [])
  return source ? <NewProjectDialog source={source} onClose={() => setSource(null)} /> : null
}
