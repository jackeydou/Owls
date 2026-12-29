import type { AgentProvider } from '@owlto/sdk/shared/agents'
import type { Failure } from '@owlto/sdk/shared/app'
import {
  joinCommandLine,
  type McpServerSpec,
  mcpNameSchema,
  splitCommandLine,
  type ToolkitAgents,
  type ToolkitMcp,
  type ToolkitTestResult,
  toolkitTargets
} from '@owlto/sdk/shared/toolkit'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import { CircleCheckIcon, LockIcon, PlusIcon, XIcon } from '@renderer/components/ui/icons'
import { SegmentedControl } from '@renderer/components/ui/segmented-control'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AgentIcon } from '../router/AgentIcon'
import { failureMessage, uiFailure } from './failures'
import { useReadyAgents } from './SettingsAgents'
import { toggledAgents } from './SettingsToolkit'
import { saveToolkit } from './toolkit-actions'

type Secret = {
  key: number
  name: string
  /** Null keeps the value saved for this name. */
  value: string | null
}

/** "All" and one chip per connected agent, the same choice as the table's columns. */
function AgentChips({
  agents,
  onChange
}: {
  agents: ToolkitAgents
  onChange(agents: ToolkitAgents): void
}) {
  const { t } = useTranslation()
  const ready = useReadyAgents()
  const all = agents === 'all'
  const chip = (key: string, checked: boolean, label: React.ReactNode, onToggle: () => void) => (
    <label key={key} className="owlto-toolkit-chip" data-checked={checked || undefined}>
      <input type="checkbox" className="owlto-check" checked={checked} onChange={onToggle} />
      {label}
    </label>
  )
  return (
    <div className="owlto-toolkit-chips">
      {chip('all', all, t('toolkit.all'), () => onChange(all ? [] : 'all'))}
      {ready.map((provider: AgentProvider) =>
        chip(
          provider,
          toolkitTargets(agents, provider),
          <>
            <AgentIcon provider={provider} />
            {t(`toolkit.column.${provider}`)}
          </>,
          () => onChange(toggledAgents(agents, provider, ready))
        )
      )}
    </div>
  )
}

/** A labeled row of the dialog; each control inside carries its own accessible name. */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="owlto-toolkit-field">
      <span aria-hidden="true">{label}</span>
      <div>{children}</div>
    </div>
  )
}

let secretKeys = 0

/** Adds an MCP server or edits one. Saved values stay hidden; an empty field keeps them. */
export function McpServerDialog({
  server,
  onClose
}: {
  server: ToolkitMcp | null
  onClose(): void
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const initial = server?.server
  const [name, setName] = useState(server?.name ?? '')
  const [type, setType] = useState<McpServerSpec['type']>(initial?.type ?? 'stdio')
  const [command, setCommand] = useState(
    initial?.type === 'stdio' ? joinCommandLine([initial.command, ...initial.args]) : ''
  )
  const [url, setUrl] = useState(initial?.type === 'http' ? initial.url : '')
  const savedNames = initial ? (initial.type === 'stdio' ? initial.env : initial.headers) : []
  const [secrets, setSecrets] = useState<Secret[]>(
    savedNames.map((secretName) => ({ key: secretKeys++, name: secretName, value: null }))
  )
  const [agents, setAgents] = useState<ToolkitAgents>(server?.agents ?? 'all')
  const [failure, setFailure] = useState<Failure | null>(null)
  const [tested, setTested] = useState<ToolkitTestResult | null>(null)

  const words = splitCommandLine(command)
  const names = secrets.map((s) => s.name.trim()).filter(Boolean)
  const spec: McpServerSpec | null =
    type === 'stdio'
      ? words.length
        ? { type, command: words[0], args: words.slice(1), env: names }
        : null
      : url.trim()
        ? { type, url: url.trim(), headers: names }
        : null
  const values = Object.fromEntries(
    secrets.filter((s) => s.name.trim()).map((s) => [s.name.trim(), s.value])
  )
  const valid = spec !== null && mcpNameSchema.safeParse(name).success
  const update = (key: number, change: Partial<Secret>) =>
    setSecrets(secrets.map((s) => (s.key === key ? { ...s, ...change } : s)))

  return (
    <Dialog
      onClose={onClose}
      aria-labelledby={titleId}
      className="owlto-settings-dialog owlto-toolkit-dialog"
    >
      <h2 id={titleId}>
        {server ? t('toolkit.mcpTitleEdit', { name: server.name }) : t('toolkit.mcpTitleNew')}
      </h2>
      <Field label={t('toolkit.name')}>
        <input
          className="router-input"
          autoComplete="off"
          spellCheck={false}
          aria-label={t('toolkit.name')}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label={t('toolkit.type')}>
        <SegmentedControl
          label={t('toolkit.type')}
          value={type}
          options={[
            { value: 'stdio', label: t('toolkit.type.stdio') },
            { value: 'http', label: t('toolkit.type.http') }
          ]}
          onValueChange={(next) => {
            setType(next)
            setTested(null)
          }}
        />
      </Field>
      {type === 'stdio' ? (
        <Field label={t('toolkit.command')}>
          <input
            className="router-input code"
            autoComplete="off"
            spellCheck={false}
            aria-label={t('toolkit.command')}
            placeholder="npx -y @playwright/mcp@latest"
            value={command}
            onChange={(event) => setCommand(event.target.value)}
          />
        </Field>
      ) : (
        <Field label={t('toolkit.url')}>
          <input
            className="router-input code"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            aria-label={t('toolkit.url')}
            placeholder="https://example.com/mcp"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </Field>
      )}
      <Field label={t(type === 'stdio' ? 'toolkit.env' : 'toolkit.headers')}>
        {secrets.map((secret) => (
          <div key={secret.key} className="owlto-toolkit-secret">
            <input
              className="router-input code"
              autoComplete="off"
              spellCheck={false}
              aria-label={t('toolkit.secretName')}
              placeholder={type === 'stdio' ? 'API_TOKEN' : 'Authorization'}
              value={secret.name}
              onChange={(event) => update(secret.key, { name: event.target.value })}
            />
            <span className="owlto-toolkit-secret-value">
              <LockIcon size={14} aria-hidden />
              <input
                className="router-input code"
                type="password"
                autoComplete="off"
                aria-label={t('toolkit.secretValue')}
                placeholder={secret.value === null ? t('toolkit.secretSaved') : ''}
                value={secret.value ?? ''}
                onChange={(event) => update(secret.key, { value: event.target.value || null })}
              />
            </span>
            <IconButton
              size="icon"
              icon={<XIcon size={14} />}
              label={t('toolkit.removeSecret', { name: secret.name || t('toolkit.secretName') })}
              onClick={() => setSecrets(secrets.filter((s) => s.key !== secret.key))}
            />
          </div>
        ))}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setSecrets([...secrets, { key: secretKeys++, name: '', value: '' }])}
        >
          <PlusIcon size={15} />
          {t(type === 'stdio' ? 'toolkit.addVariable' : 'toolkit.addHeader')}
        </Button>
      </Field>
      <hr className="owlto-toolkit-rule" />
      <Field label={t('toolkit.agents')}>
        <AgentChips agents={agents} onChange={setAgents} />
      </Field>
      {failure ? (
        <p className="owlto-toolkit-failure" role="alert">
          {failureMessage(failure)}
        </p>
      ) : null}
      <footer className="owlto-toolkit-footer">
        <span className="owlto-toolkit-test">
          <ActionButton
            size="sm"
            variant="outline"
            disabled={!spec}
            onAction={async () => {
              if (!spec) return 'quiet'
              setTested(null)
              const reply = await window.owlto.toolkit.testMcp({
                id: server?.id ?? null,
                server: spec,
                secrets: values
              })
              if (!reply.ok) throw new Error(reply.error.message)
              setTested(reply.value)
              return 'quiet'
            }}
          >
            {t('toolkit.test')}
          </ActionButton>
          {tested ? (
            <span
              className="owlto-toolkit-test-result"
              data-ok={tested.ok || undefined}
              role="status"
            >
              {tested.ok ? (
                <>
                  <CircleCheckIcon size={15} aria-hidden />
                  {t('toolkit.testOk', { count: tested.tools })}
                </>
              ) : (
                tested.message
              )}
            </span>
          ) : null}
        </span>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <ActionButton
          size="sm"
          disabled={!valid}
          onAction={async () => {
            if (!spec) return 'quiet'
            setFailure(null)
            try {
              await saveToolkit(() =>
                window.owlto.toolkit.saveMcp({
                  id: server?.id ?? null,
                  name: name.trim(),
                  server: spec,
                  secrets: values,
                  agents
                })
              )
              onClose()
            } catch (error) {
              setFailure(uiFailure(error))
            }
            return 'quiet'
          }}
        >
          {t(server ? 'toolkit.save' : 'toolkit.create')}
        </ActionButton>
      </footer>
    </Dialog>
  )
}

/** Adds every server in pasted `mcpServers` JSON, as other apps' settings files write it. */
export function McpJsonDialog({ onClose }: { onClose(): void }) {
  const { t } = useTranslation()
  const titleId = useId()
  const [json, setJson] = useState('')
  const [agents, setAgents] = useState<ToolkitAgents>('all')
  const [failure, setFailure] = useState<Failure | null>(null)
  return (
    <Dialog
      onClose={onClose}
      aria-labelledby={titleId}
      className="owlto-settings-dialog owlto-toolkit-dialog"
    >
      <h2 id={titleId}>{t('toolkit.jsonTitle')}</h2>
      <textarea
        className="owlto-setting-textarea code"
        aria-label={t('toolkit.jsonLabel')}
        placeholder={t('toolkit.jsonPlaceholder')}
        rows={10}
        spellCheck={false}
        value={json}
        onChange={(event) => setJson(event.target.value)}
      />
      <Field label={t('toolkit.agents')}>
        <AgentChips agents={agents} onChange={setAgents} />
      </Field>
      {failure ? (
        <p className="owlto-toolkit-failure" role="alert">
          {failureMessage(failure)}
        </p>
      ) : null}
      <footer>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <ActionButton
          size="sm"
          disabled={!json.trim()}
          onAction={async () => {
            setFailure(null)
            try {
              await saveToolkit(() => window.owlto.toolkit.importMcpJson({ json, agents }))
              onClose()
            } catch (error) {
              setFailure(uiFailure(error))
            }
            return 'quiet'
          }}
        >
          {t('toolkit.create')}
        </ActionButton>
      </footer>
    </Dialog>
  )
}
