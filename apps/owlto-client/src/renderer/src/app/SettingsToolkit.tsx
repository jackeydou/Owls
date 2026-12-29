import type { AgentProvider } from '@owlto/sdk/shared/agents'
import {
  joinCommandLine,
  type ToolkitAgents,
  type ToolkitKind,
  type ToolkitMcp,
  toolkitTargets
} from '@owlto/sdk/shared/toolkit'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  ChevronDownIcon,
  EllipsisIcon,
  FolderOpenIcon,
  PencilIcon,
  PlusIcon,
  SparklesIcon,
  TrashIcon
} from '@renderer/components/ui/icons'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger
} from '@renderer/components/ui/menu'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AgentIcon } from '../router/AgentIcon'
import { McpIcon } from './McpIcon'
import { useReadyAgents } from './SettingsAgents'
import { SettingsTabs } from './SettingsTabs'
import { useAppStore } from './store'
import { McpJsonDialog, McpServerDialog } from './ToolkitDialogs'
import { saveToolkitQuietly } from './toolkit-actions'
import './toolkit.css'

type Row = {
  kind: ToolkitKind
  id: string
  name: string
  detail: string
  agents: ToolkitAgents
}

/** The agents an item goes to after `provider`'s box is clicked. */
export function toggledAgents(
  agents: ToolkitAgents,
  provider: AgentProvider,
  ready: readonly AgentProvider[]
): ToolkitAgents {
  const current = agents === 'all' ? [...ready] : agents
  return current.includes(provider)
    ? current.filter((p) => p !== provider)
    : [...current, provider].sort()
}

/** A checkbox in the table; dimmed when "All" already covers it. */
function Check({
  checked,
  covered = false,
  label,
  onChange
}: {
  checked: boolean
  covered?: boolean
  label: string
  onChange(): void
}) {
  return (
    <span className="owlto-toolkit-cell">
      <input
        type="checkbox"
        className="owlto-check"
        data-covered={covered || undefined}
        checked={checked}
        aria-label={label}
        onChange={onChange}
      />
    </span>
  )
}

function columns(agents: number): React.CSSProperties {
  return { gridTemplateColumns: `minmax(0, 1fr) 52px repeat(${agents}, 88px) 36px` }
}

function ToolkitTable({
  kind,
  rows,
  empty,
  menu
}: {
  kind: ToolkitKind
  rows: Row[]
  empty: string
  menu(row: Row): React.ReactNode
}) {
  const { t } = useTranslation()
  const agents = useReadyAgents()
  const setAgents = (row: Row, next: ToolkitAgents) =>
    void saveToolkitQuietly(() =>
      window.owlto.toolkit.setAgents({ kind, id: row.id, agents: next })
    )
  if (!rows.length) return <p className="owlto-toolkit-empty">{empty}</p>
  return (
    <>
      <div className="owlto-toolkit-columns owlto-toolkit-head" style={columns(agents.length)}>
        <span />
        <span>{t('toolkit.all')}</span>
        {agents.map((provider) => (
          <span key={provider} className="owlto-toolkit-agent">
            <AgentIcon provider={provider} />
            <span>{t(`toolkit.column.${provider}`)}</span>
          </span>
        ))}
        <span />
      </div>
      <ul className="owlto-toolkit-list" data-kind={kind}>
        {rows.map((row) => {
          const all = row.agents === 'all'
          return (
            <li key={row.id} className="owlto-toolkit-columns" style={columns(agents.length)}>
              <span className="owlto-toolkit-name">
                <span className="owlto-toolkit-glyph" aria-hidden="true">
                  {kind === 'skill' ? <SparklesIcon size={15} /> : <McpIcon size={15} />}
                </span>
                <span>
                  <strong>{row.name}</strong>
                  {row.detail ? <small>{row.detail}</small> : null}
                </span>
              </span>
              <Check
                checked={all}
                label={t('toolkit.forAll', { item: row.name })}
                onChange={() => setAgents(row, all ? [] : 'all')}
              />
              {agents.map((provider) => (
                <Check
                  key={provider}
                  checked={toolkitTargets(row.agents, provider)}
                  covered={all}
                  label={t('toolkit.forAgent', {
                    item: row.name,
                    agent: t(`agent.${provider}`)
                  })}
                  onChange={() => setAgents(row, toggledAgents(row.agents, provider, agents))}
                />
              ))}
              <span className="owlto-toolkit-cell">{menu(row)}</span>
            </li>
          )
        })}
      </ul>
    </>
  )
}

function RemoveDialog({ row, onClose }: { row: Row; onClose(): void }) {
  const { t } = useTranslation()
  const titleId = useId()
  return (
    <Dialog onClose={onClose} aria-labelledby={titleId} className="owlto-settings-dialog">
      <h2 id={titleId}>{t('toolkit.removeTitle', { item: row.name })}</h2>
      <p>{t(row.kind === 'skill' ? 'toolkit.removeSkillBody' : 'toolkit.removeMcpBody')}</p>
      <footer>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <ActionButton
          size="sm"
          variant="destructive"
          onAction={async () => {
            if (
              await saveToolkitQuietly(() =>
                window.owlto.toolkit.remove({ kind: row.kind, id: row.id })
              )
            )
              onClose()
            return 'quiet'
          }}
        >
          {t('toolkit.remove')}
        </ActionButton>
      </footer>
    </Dialog>
  )
}

function RowMenu({ row, children }: { row: Row; children: React.ReactNode }) {
  const { t } = useTranslation()
  return (
    <Menu>
      <MenuTrigger asChild>
        <IconButton
          size="icon"
          icon={<EllipsisIcon size={16} />}
          label={t('toolkit.actions', { item: row.name })}
        />
      </MenuTrigger>
      <MenuContent align="end">{children}</MenuContent>
    </Menu>
  )
}

function SkillsTab() {
  const { t } = useTranslation()
  const skills = useAppStore((s) => s.settings.toolkit.skills)
  const [removing, setRemoving] = useState<Row | null>(null)
  const rows = skills
    .map((s) => ({
      kind: 'skill' as const,
      id: s.id,
      name: s.name,
      detail: s.description,
      agents: s.agents
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return (
    <>
      <ToolkitTable
        kind="skill"
        rows={rows}
        empty={t('toolkit.noSkills')}
        menu={(row) => (
          <RowMenu row={row}>
            <MenuItem onSelect={() => void window.owlto.toolkit.revealSkill(row.id)}>
              <FolderOpenIcon size={15} />
              {t('toolkit.reveal')}
            </MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={() => setRemoving(row)}>
              <TrashIcon size={15} />
              {t('toolkit.remove')}
            </MenuItem>
          </RowMenu>
        )}
      />
      {removing ? <RemoveDialog row={removing} onClose={() => setRemoving(null)} /> : null}
    </>
  )
}

/** A server's command line or URL, as its row shows it. */
export function mcpDetail(server: ToolkitMcp['server']): string {
  return server.type === 'stdio' ? joinCommandLine([server.command, ...server.args]) : server.url
}

type McpDialog = { kind: 'edit'; server: ToolkitMcp | null } | { kind: 'json' }

function McpTab({ onOpen }: { onOpen(dialog: McpDialog): void }) {
  const { t } = useTranslation()
  const servers = useAppStore((s) => s.settings.toolkit.mcp)
  const [removing, setRemoving] = useState<Row | null>(null)
  const rows = servers
    .map((m) => ({
      kind: 'mcp' as const,
      id: m.id,
      name: m.name,
      detail: mcpDetail(m.server),
      agents: m.agents
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return (
    <>
      <ToolkitTable
        kind="mcp"
        rows={rows}
        empty={t('toolkit.noMcp')}
        menu={(row) => (
          <RowMenu row={row}>
            <MenuItem
              onSelect={() => {
                const server = servers.find((m) => m.id === row.id)
                if (server) onOpen({ kind: 'edit', server })
              }}
            >
              <PencilIcon size={15} />
              {t('toolkit.edit')}
            </MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={() => setRemoving(row)}>
              <TrashIcon size={15} />
              {t('toolkit.remove')}
            </MenuItem>
          </RowMenu>
        )}
      />
      {removing ? <RemoveDialog row={removing} onClose={() => setRemoving(null)} /> : null}
    </>
  )
}

/** Settings → Agents → Skills & MCP: one table per tab, a column per connected coding agent. */
export function ToolkitSettingsPane() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<ToolkitKind>('skill')
  const [dialog, setDialog] = useState<McpDialog | null>(null)
  const actions =
    tab === 'skill' ? (
      <ActionButton
        size="sm"
        variant="outline"
        icon={<PlusIcon size={15} />}
        onAction={async () => {
          await saveToolkitQuietly(() => window.owlto.toolkit.addSkill())
          return 'quiet'
        }}
      >
        {t('toolkit.addSkill')}
      </ActionButton>
    ) : (
      <Menu>
        <MenuTrigger asChild>
          <Button size="sm" variant="outline">
            <PlusIcon size={15} />
            {t('toolkit.add')}
            <ChevronDownIcon size={14} />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={() => setDialog({ kind: 'edit', server: null })}>
            <PlusIcon size={15} />
            {t('toolkit.newMcp')}
          </MenuItem>
          <MenuItem onSelect={() => setDialog({ kind: 'json' })}>
            <PencilIcon size={15} />
            {t('toolkit.pasteJson')}
          </MenuItem>
        </MenuContent>
      </Menu>
    )
  return (
    <section className="owlto-settings-section owlto-toolkit">
      <h2>{t('toolkit.title')}</h2>
      <SettingsTabs<ToolkitKind>
        label={t('toolkit.title')}
        tabs={[
          { id: 'skill', label: t('toolkit.skills'), icon: <SparklesIcon size={15} /> },
          { id: 'mcp', label: t('toolkit.mcp'), icon: <McpIcon size={15} /> }
        ]}
        current={tab}
        onSelect={setTab}
        actions={actions}
      >
        {tab === 'skill' ? <SkillsTab /> : <McpTab onOpen={setDialog} />}
      </SettingsTabs>
      {dialog?.kind === 'edit' ? (
        <McpServerDialog server={dialog.server} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'json' ? <McpJsonDialog onClose={() => setDialog(null)} /> : null}
    </section>
  )
}
