import { createHash } from 'node:crypto'
import Database from 'better-sqlite3'
import { desc, eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { defaultAgentConfigs, providerSchema } from '../../shared/agents.js'
import type { AgentProvider, AppSettings, Project, Session, SessionHead } from '../../shared/app.js'
import {
  defaultAppLogo,
  defaultExperimentsSettings,
  defaultFeatureSettings,
  defaultGuide,
  defaultLayoutSettings,
  legacyThreadMode,
  migrateConnectedAgents,
  migrateThreadMode,
  projectSchema,
  sessionHead,
  sessionHeadSchema,
  sessionSchema,
  settingsSchema
} from '../../shared/app.js'
import { defaultDeviceSettings } from '../../shared/assistant.js'
import { defaultBrowserSettings } from '../../shared/browser-panel.js'
import { defaultMemorySettings } from '../../shared/memory.js'
import { defaultMiniappSettings } from '../../shared/miniapps.js'
import { defaultProfile } from '../../shared/profile.js'
import { defaultRouterSettings } from '../../shared/router.js'
import { defaultSimulatorSettings } from '../../shared/simulator.js'
import { defaultThreadTitleSettings } from '../../shared/thread-titles.js'
import { defaultToolkitSettings } from '../../shared/toolkit.js'
import { loadDeviceIdentity } from '../sync/device-identity.js'
import { logChange } from '../sync/sync-log.js'
import { OwltoError } from './errors.js'
import { commandsTable, projectsTable, sessionsTable, settingsTable } from './schema.js'

/** The SQLite client the store and drizzle run on: better-sqlite3's API. */
export type SqliteClient = Database.Database

export class OwltoStore {
  private readonly sqlite: Database.Database
  /** Heads read for the runtimes that have not asked yet; a write drops its provider's. */
  private unreadHeads = new Map<AgentProvider, SessionHead[]>()
  /** Shared with the Router store so both write through one connection. */
  readonly db
  /** This device, the owner of every record written through this store. */
  readonly deviceId: string
  /** `database` is a file path, or an open client, which tests pass. */
  constructor(database: string | Database.Database, migrationsFolder: string) {
    this.sqlite = typeof database === 'string' ? new Database(database) : database
    this.sqlite.pragma('journal_mode = WAL')
    this.db = drizzle(this.sqlite)
    migrate(this.db, { migrationsFolder })
    this.deviceId = loadDeviceIdentity(this.db).deviceId
  }
  settings(): AppSettings {
    const row = this.db.select().from(settingsTable).get()
    return row
      ? settingsSchema.parse(migrateThreadMode(migrateConnectedAgents(row.value)))
      : {
          executablePath: null,
          agents: defaultAgentConfigs,
          theme: 'system',
          skin: 'standard',
          language: 'en',
          sendKey: 'enter',
          appLogo: defaultAppLogo,
          sidebarCollapsed: false,
          claudeExecutablePath: null,
          cursorExecutablePath: null,
          antigravityExecutablePath: null,
          router: defaultRouterSettings,
          memory: defaultMemorySettings,
          miniapps: defaultMiniappSettings,
          toolkit: defaultToolkitSettings,
          titles: defaultThreadTitleSettings,
          layout: defaultLayoutSettings,
          experiments: defaultExperimentsSettings,
          features: defaultFeatureSettings,
          updateChannel: null,
          pullRequestFollowUps: true,
          requestNotifications: true,
          usageData: true,
          workspacePath: null,
          appsPath: null,
          workspaceDismissed: [],
          agentTiers: [],
          connectedAgents: [],
          openInApp: null,
          profile: defaultProfile,
          initialRouterPending: false,
          guide: defaultGuide,
          onboarding: 'pending',
          remoteAccess: false,
          remoteRelay: false,
          remoteRelayServer: null,
          remoteKeepAwake: false,
          browser: defaultBrowserSettings,
          browserDownloadsPath: null,
          notesLocation: 'local',
          simulator: defaultSimulatorSettings,
          deviceIcons: {},
          device: defaultDeviceSettings
        }
  }
  /**
   * The thread mode the saved settings still carry from before the two modes merged: true for
   * single-thread mode, false for the thread list, null once saved since.
   */
  legacyThreadMode(): boolean | null {
    const row = this.db.select().from(settingsTable).get()
    return row ? legacyThreadMode(row.value) : null
  }
  saveSettings(value: AppSettings): AppSettings {
    const settings = settingsSchema.parse(value)
    this.db
      .insert(settingsTable)
      .values({ id: 'settings', value: settings })
      .onConflictDoUpdate({ target: settingsTable.id, set: { value: settings } })
      .run()
    return settings
  }
  /**
   * A provider's sessions without their conversations, newest first. SQLite drops the
   * conversation, so it never reaches this process's memory. That still reads the whole
   * table, so the runtimes, which start one after another, share one pass over it.
   */
  sessionHeads(provider: AgentProvider): SessionHead[] {
    if (!this.unreadHeads.has(provider)) {
      this.unreadHeads = new Map(providerSchema.options.map((p) => [p, []]))
      const rows = this.db
        .select({
          head: sql<string>`json_remove(${sessionsTable.value}, '$.items', '$.diff')`
        })
        .from(sessionsTable)
        .orderBy(desc(sessionsTable.updatedAt))
        .all()
      for (const row of rows) {
        const head = sessionHead(sessionHeadSchema.parse(JSON.parse(row.head)))
        this.unreadHeads.get(head.provider)?.push(head)
      }
    }
    const heads = this.unreadHeads.get(provider) ?? []
    this.unreadHeads.delete(provider)
    return heads
  }
  /** One session with its conversation. */
  session(id: string): Session | null {
    const row = this.db.select().from(sessionsTable).where(eq(sessionsTable.id, id)).get()
    return row ? sessionSchema.parse(row.value) : null
  }
  saveSession(value: Session): void {
    const session = sessionSchema.parse(value)
    this.unreadHeads.delete(session.provider)
    this.db.transaction((tx) => {
      tx.insert(sessionsTable)
        .values({
          id: session.id,
          ownerDeviceId: this.deviceId,
          updatedAt: session.updatedAt,
          value: session
        })
        .onConflictDoUpdate({
          target: sessionsTable.id,
          set: { updatedAt: session.updatedAt, value: session }
        })
        .run()
      logChange(tx, 'session', session.id)
    })
  }
  removeSession(id: string): void {
    this.unreadHeads.clear()
    this.db.transaction((tx) => {
      tx.delete(commandsTable).where(eq(commandsTable.sessionId, id)).run()
      tx.delete(sessionsTable).where(eq(sessionsTable.id, id)).run()
      logChange(tx, 'session', id)
    })
  }
  /**
   * The projects Owlto shows and dispatches to. The Apps project is left out while the mini
   * apps switch is off; its row stays, so turning it back on brings its threads back.
   */
  projects(): Project[] {
    const miniapps = this.settings().features.miniapps
    return this.allProjects().filter((project) => miniapps || project.fixed !== 'apps')
  }
  /** Every project row, hidden ones included. */
  allProjects(): Project[] {
    return this.db
      .select()
      .from(projectsTable)
      .all()
      .map((row) => projectSchema.parse(row.value))
      .sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path))
  }
  saveProject(project: Project): void {
    this.db.transaction((tx) => {
      tx.insert(projectsTable)
        .values({ id: project.id, ownerDeviceId: this.deviceId, value: project })
        .onConflictDoUpdate({ target: projectsTable.id, set: { value: project } })
        .run()
      logChange(tx, 'project', project.id)
    })
  }
  /** Forgets a project; its folder and the work done there stay. */
  deleteProject(projectId: string): void {
    this.db.transaction((tx) => {
      tx.delete(projectsTable).where(eq(projectsTable.id, projectId)).run()
      logChange(tx, 'project', projectId)
    })
  }
  acceptCommand(id: string, sessionId: string, text: string): boolean {
    const inputHash = createHash('sha256').update(sessionId).update('\0').update(text).digest('hex')
    const existing = this.db.select().from(commandsTable).where(eq(commandsTable.id, id)).get()
    if (existing) {
      if (existing.inputHash !== inputHash)
        throw new OwltoError(
          'invalid_request',
          'Command ID was already used for a different message.'
        )
      return false
    }
    this.db.insert(commandsTable).values({ id, sessionId, inputHash }).run()
    return true
  }
  close(): void {
    this.sqlite.close()
  }
}
