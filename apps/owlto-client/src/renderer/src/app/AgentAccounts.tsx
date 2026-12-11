import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { ExternalLinkIcon, FolderOpenIcon } from '@renderer/components/ui/icons'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AcpProvider } from '../../../shared/agents'
import type { AgentProvider, AppSettings, CodexConnection, Failure } from '../../../shared/app'
import { useAgentPresence, useDetectedPath } from './agent-detection'
import { failureMessage, uiFailure } from './failures'
import { SettingRow } from './SettingRow'
import { agentConnection, useAppStore } from './store'

/**
 * The account row's button carries the connection state: a primary Connect while
 * disconnected, and a red Disconnect once connected.
 */
function ConnectionButton({
  provider,
  status,
  running,
  missing,
  onConnect
}: {
  provider: AgentProvider
  status: CodexConnection['status']
  running: boolean
  /** Its CLI was not found: connecting would only fail, so Browse is the way forward. */
  missing: boolean
  onConnect(): void
}) {
  const { t } = useTranslation()
  const disconnectAgent = useAppStore((s) => s.disconnectAgent)
  if (status === 'ready')
    return (
      <ActionButton
        size="sm"
        variant="danger"
        disabled={running}
        onAction={() => disconnectAgent(provider)}
      >
        {t('agentDisconnect')}
      </ActionButton>
    )
  const busy = status === 'connecting'
  return (
    <Button size="sm" disabled={running || missing} pending={busy} onClick={onConnect}>
      {busy ? t('agentConnecting') : status === 'error' ? t('agentReconnect') : t('agentConnect')}
    </Button>
  )
}

/**
 * What the account and Location rows show before connecting: whether the CLI is on this
 * Mac, and where. Nothing connects until the user presses Connect.
 */
function useDetectedRow(provider: AgentProvider, explicit: string | null, live: string | null) {
  const { t } = useTranslation()
  const presence = useAgentPresence(provider)
  const detected = useDetectedPath(provider)
  const missing = presence === 'missing'
  return {
    missing,
    notConnected: missing ? t('agentNotDetected') : t('notConnected'),
    path: live ?? explicit ?? detected ?? (missing ? t('agentNotDetected') : t('autoDetect'))
  }
}

/** "Plan · Max" under the account, when the agent reports a plan. */
function planText(plan: string | null | undefined, label: string): string | null {
  return plan ? `${label} · ${plan.charAt(0).toUpperCase()}${plan.slice(1)}` : null
}

/**
 * The line under an agent's name on its card: the signed-in account and plan, or why it
 * cannot run yet. `missing` is true when its CLI is not on this Mac.
 */
export function useAgentSummary(provider: AgentProvider): { line: string; missing: boolean } {
  const { t } = useTranslation()
  const connection = useAppStore((s) => agentConnection(s, provider))
  const missing = useAgentPresence(provider) === 'missing'
  if (connection.status !== 'ready')
    return { line: missing ? t('agentNotDetected') : t('notConnected'), missing }
  const account = connection.account
  const email = 'email' in account ? account.email : null
  const plan = 'plan' in account ? planText(account.plan, t('subscription')) : null
  const fallback =
    account.kind === 'api-key'
      ? t('apiKey')
      : account.kind === 'signed-out'
        ? t('signedOut')
        : t(`agent.${provider}`)
  return { line: [email ?? fallback, plan].filter(Boolean).join(' · '), missing }
}

/**
 * Connects an agent from its card. Disabled while its CLI is missing: the card's details
 * then offer Browse instead.
 */
export function AgentConnectButton({ provider }: { provider: AgentProvider }) {
  const status = useAppStore((s) => agentConnection(s, provider).status)
  const missing = useAgentPresence(provider) === 'missing'
  const connect = useAppStore((s) =>
    provider === 'claude-code'
      ? s.connectClaude
      : provider === 'codex'
        ? s.connect
        : provider === 'cursor'
          ? s.connectCursor
          : s.connectAntigravity
  )
  return (
    <ConnectionButton
      provider={provider}
      status={status}
      running={false}
      missing={missing}
      onConnect={() => void connect()}
    />
  )
}

/** Each agent's account and location rows, shown when its card on the Agents page opens. */
export const AGENT_ACCOUNT_PANES: Record<AgentProvider, () => React.JSX.Element> = {
  'claude-code': ClaudeSettingsPane,
  codex: CodexSettingsPane,
  cursor: () => <AcpSettingsPane provider="cursor" />,
  antigravity: () => <AcpSettingsPane provider="antigravity" />
}

function ExecutableRow({
  path,
  version,
  disabled,
  onBrowse
}: {
  path: string
  version: string | null
  disabled: boolean
  onBrowse(): void
}) {
  const { t } = useTranslation()
  return (
    <SettingRow
      label={t('agentLocation')}
      detail={
        <>
          <code className="owlto-path">{path}</code>
          {version ? <div className="owlto-version">{version}</div> : null}
        </>
      }
    >
      <Button size="sm" variant="outline" disabled={disabled} onClick={onBrowse}>
        <FolderOpenIcon size={16} />
        {t('browse')}
      </Button>
    </SettingRow>
  )
}

function ClaudeSettingsPane() {
  const { t } = useTranslation()
  const claude = useAppStore((s) => s.claude)
  const settings = useAppStore((s) => s.settings)
  const running = useAppStore((s) =>
    s.sessions.some(
      (session) =>
        session.provider === 'claude-code' &&
        ['running', 'starting', 'waiting'].includes(session.status)
    )
  )
  const connectClaude = useAppStore((s) => s.connectClaude)
  const selectClaudeExecutable = useAppStore((s) => s.selectClaudeExecutable)
  const account = claude.account
  const ready = claude.status === 'ready'
  const row = useDetectedRow('claude-code', settings.claudeExecutablePath, claude.executablePath)
  return (
    <>
      <SettingRow
        label={
          !ready
            ? row.notConnected
            : account.kind === 'claude'
              ? (account.email ?? t('claudeAccount'))
              : account.kind === 'api-key'
                ? t('apiKey')
                : account.kind === 'external'
                  ? t('external')
                  : t('claudeAccount')
        }
        description={
          ready && account.kind === 'claude' ? planText(account.plan, t('subscription')) : null
        }
      >
        <ConnectionButton
          provider="claude-code"
          status={claude.status}
          running={running}
          missing={row.missing}
          onConnect={() => void connectClaude()}
        />
      </SettingRow>
      {claude.error ? (
        <div role="alert" className="owlto-inline-error">
          {failureMessage(claude.error)}
        </div>
      ) : null}
      <ExecutableRow
        path={row.path}
        version={claude.version}
        disabled={claude.status === 'connecting' || running}
        onBrowse={() => void selectClaudeExecutable()}
      />
      <p className="owlto-note">
        {t('claudeSignInHelp')}{' '}
        <a href="https://code.claude.com/docs/en/setup" target="_blank" rel="noreferrer">
          {t('installLink')} <ExternalLinkIcon size={12} />
        </a>
      </p>
    </>
  )
}

/** What differs between the settings panes of the worker-only ACP agents. */
const ACP_PANES = {
  cursor: {
    account: 'cursorAccount',
    signInHelp: 'cursorSignInHelp',
    installUrl: 'https://cursor.com/cli',
    executable: (settings: AppSettings) => settings.cursorExecutablePath
  },
  antigravity: {
    account: 'antigravityAccount',
    signInHelp: 'antigravitySignInHelp',
    installUrl: 'https://antigravity.google/docs/cli/reference/',
    executable: (settings: AppSettings) => settings.antigravityExecutablePath
  }
} as const satisfies Record<
  AcpProvider,
  {
    account: string
    signInHelp: string
    installUrl: string
    executable(settings: AppSettings): string | null
  }
>

/** A worker-only agent Owlto drives over ACP: Cursor or Antigravity. */
function AcpSettingsPane({ provider }: { provider: AcpProvider }) {
  const { t } = useTranslation()
  const pane = ACP_PANES[provider]
  const connection = useAppStore((s) => s[provider])
  const settings = useAppStore((s) => s.settings)
  const running = useAppStore((s) =>
    s.sessions.some(
      (session) =>
        session.provider === provider && ['running', 'starting', 'waiting'].includes(session.status)
    )
  )
  const connect = useAppStore((s) =>
    provider === 'cursor' ? s.connectCursor : s.connectAntigravity
  )
  const selectExecutable = useAppStore((s) =>
    provider === 'cursor' ? s.selectCursorExecutable : s.selectAntigravityExecutable
  )
  const account = connection.account
  const ready = connection.status === 'ready'
  const row = useDetectedRow(provider, pane.executable(settings), connection.executablePath)
  return (
    <>
      <SettingRow
        label={
          !ready
            ? row.notConnected
            : account.kind === 'signed-in'
              ? (account.email ?? t(pane.account))
              : account.kind === 'signed-out'
                ? t('signedOut')
                : t(pane.account)
        }
      >
        <ConnectionButton
          provider={provider}
          status={connection.status}
          running={running}
          missing={row.missing}
          onConnect={() => void connect()}
        />
      </SettingRow>
      {connection.error ? (
        <div role="alert" className="owlto-inline-error">
          {failureMessage(connection.error)}
        </div>
      ) : null}
      <ExecutableRow
        path={row.path}
        version={connection.version}
        disabled={connection.status === 'connecting' || running}
        onBrowse={() => void selectExecutable()}
      />
      <p className="owlto-note">
        {t(pane.signInHelp)}{' '}
        <a href={pane.installUrl} target="_blank" rel="noreferrer">
          {t('installLink')} <ExternalLinkIcon size={12} />
        </a>
      </p>
    </>
  )
}

function CodexSettingsPane() {
  const { t } = useTranslation()
  const connection = useAppStore((s) => s.connection)
  const settings = useAppStore((s) => s.settings)
  const connect = useAppStore((s) => s.connect)
  const disconnectAgent = useAppStore((s) => s.disconnectAgent)
  const selectExecutable = useAppStore((s) => s.selectExecutable)
  const running = useAppStore((s) =>
    s.sessions.some(
      (session) =>
        session.provider === 'codex' && ['running', 'starting', 'waiting'].includes(session.status)
    )
  )
  const [signingIn, setSigningIn] = useState(false)
  const [loginError, setLoginError] = useState<Failure | null>(null)
  const account = connection.account
  const ready = connection.status === 'ready'
  const row = useDetectedRow('codex', settings.executablePath, connection.executablePath)
  useEffect(() => {
    if (account.kind !== 'signed-out') setSigningIn(false)
  }, [account.kind])
  async function signIn() {
    setSigningIn(true)
    setLoginError(null)
    try {
      const result = await window.owlto.signIn()
      if (!result.ok) {
        setLoginError(result.error)
        setSigningIn(false)
      }
    } catch (error) {
      setLoginError(uiFailure(error))
      setSigningIn(false)
    }
  }
  return (
    <>
      <SettingRow
        label={
          !ready
            ? row.notConnected
            : account.kind === 'chatgpt'
              ? (account.email ?? 'ChatGPT')
              : account.kind === 'api-key'
                ? t('apiKey')
                : account.kind === 'external'
                  ? t('external')
                  : t('signedOut')
        }
        description={
          ready && account.kind === 'chatgpt' ? planText(account.plan, t('subscription')) : null
        }
      >
        <div className="owlto-settings-actions">
          {signingIn ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void window.owlto.cancelSignIn().then((result) => {
                  if (!result.ok) setLoginError(result.error)
                  setSigningIn(false)
                })
              }}
            >
              {t('cancelSignIn')}
            </Button>
          ) : null}
          {ready && account.kind === 'signed-out' ? (
            <Button size="sm" pending={signingIn} onClick={() => void signIn()}>
              {signingIn ? t('signingIn') : t('signIn')}
            </Button>
          ) : null}
          {connection.status === 'connecting' ? (
            <ActionButton size="sm" variant="ghost" onAction={() => disconnectAgent('codex')}>
              {t('cancel')}
            </ActionButton>
          ) : null}
          <ConnectionButton
            provider="codex"
            status={connection.status}
            running={running}
            missing={row.missing}
            onConnect={() => void connect()}
          />
        </div>
      </SettingRow>
      {connection.error || loginError ? (
        <div role="alert" className="owlto-inline-error">
          {failureMessage(loginError ?? connection.error)}
        </div>
      ) : null}
      <ExecutableRow
        path={row.path}
        version={connection.version}
        disabled={connection.status === 'connecting' || running}
        onBrowse={() => void selectExecutable()}
      />
      <p className="owlto-note">
        {t('installHelp')}{' '}
        <a href="https://developers.openai.com/codex/cli" target="_blank" rel="noreferrer">
          {t('installLink')} <ExternalLinkIcon size={12} />
        </a>
      </p>
    </>
  )
}
