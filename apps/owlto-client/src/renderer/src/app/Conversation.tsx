import type { AgentRequest, SessionItem } from '@owlto/sdk/shared/app'
import { Button } from '@renderer/components/ui/button'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  FileCodeIcon,
  type IconComponent,
  InfoIcon,
  ScrollTextIcon,
  ShieldCheckIcon,
  SparklesIcon,
  TerminalIcon,
  WaypointsIcon,
  XIcon
} from '@renderer/components/ui/icons'
import { code } from '@streamdown/code'
import { type ReactNode, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Streamdown, type StreamdownProps } from 'streamdown'
import {
  messageDirectiveRenderer,
  remarkMessageDirectives
} from '../cards/note-directives/remark-note-directives'
import { FileLink } from '../files/FileLink'
import { markdownRemarkPlugins } from '../files/remark-file-links'
import { useScopeDevice } from '../remote/device-scope'
import { markdownLinkComponents } from './MarkdownLink'
import { mermaidRenderer } from './MermaidDiagram'
import { math } from './markdown-math'
import { type AgentSpeaker, OwlAvatar } from './OwlAvatar'
import { useAppStore } from './store'

const plugins = { code, math, renderers: [mermaidRenderer, messageDirectiveRenderer] }
const remarkPlugins = [...markdownRemarkPlugins, remarkMessageDirectives]
/** How a caller extends assistant Markdown, such as the Router's worker references. */
export type MarkdownExtension = Pick<
  StreamdownProps,
  'allowedTags' | 'components' | 'literalTagContent'
> & { prepare(text: string): string }
export function ConversationItem({
  item,
  agent,
  speaker,
  markdown,
  actions
}: {
  item: SessionItem
  agent: string
  speaker: AgentSpeaker
  markdown?: MarkdownExtension
  /** More buttons for the finished reply's action row, after Copy. */
  actions?: ReactNode
}) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const extraComponents = markdown?.components
  const components = useMemo(
    () =>
      extraComponents ? { ...markdownLinkComponents, ...extraComponents } : markdownLinkComponents,
    [extraComponents]
  )
  if (item.kind === 'user') return <div className="owlto-user-message">{item.text}</div>
  if (item.kind === 'assistant')
    return (
      <article className="owlto-assistant-message">
        <div className="owlto-message-label">
          <OwlAvatar speaker={speaker} />
          {agent}
        </div>
        <div className="owlto-markdown markdown-body">
          <Streamdown
            plugins={plugins}
            controls={false}
            isAnimating={item.status === 'running'}
            allowedTags={markdown?.allowedTags}
            components={components}
            remarkPlugins={remarkPlugins}
            literalTagContent={markdown?.literalTagContent}
          >
            {markdown ? markdown.prepare(item.text) : item.text}
          </Streamdown>
        </div>
        {item.status !== 'running' && item.text ? (
          <div className="owlto-message-actions">
            <div className="owlto-message-actions-group">
              <IconButton
                size="sm"
                label={t(copied ? 'copied' : 'copy')}
                tooltip={t(copied ? 'copied' : 'copy')}
                icon={copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
                onClick={() => {
                  void navigator.clipboard.writeText(item.text).then(() => setCopied(true))
                }}
              />
              {actions}
            </div>
          </div>
        ) : null}
      </article>
    )
  if (item.kind === 'worker' || (!item.text && !item.detail)) return null
  return <ActivityItem item={item} />
}
const ACTIVITY_ICONS: Partial<Record<SessionItem['kind'], IconComponent>> = {
  command: TerminalIcon,
  files: FileCodeIcon,
  reasoning: WaypointsIcon,
  plan: ScrollTextIcon,
  tool: SparklesIcon
}
/**
 * A tool call is one quiet line, such as "Ran git status", that opens to show the full
 * command, its output, and whether it succeeded.
 */
function ActivityItem({ item }: { item: SessionItem }) {
  const { t } = useTranslation()
  const Icon = ACTIVITY_ICONS[item.kind] ?? InfoIcon
  const running = item.status === 'running'
  const firstLine = item.text.split('\n')[0]
  const verb = t(`activity.${item.kind}.${running ? 'running' : 'done'}`)
  // Files list every path; the line names the first and counts the rest.
  const paths = item.kind === 'files' ? item.text.split('\n').filter(Boolean) : []
  const preview =
    paths.length > 1
      ? t('activity.morePaths', { path: paths[0], count: paths.length - 1 })
      : firstLine
  return (
    <details className={`owlto-activity ${item.status}`}>
      <summary>
        <Icon size={16} />
        <span
          className={running ? 'owlto-activity-line owlto-activity-shimmer' : 'owlto-activity-line'}
        >
          <span>{verb}</span>
          {item.kind === 'command' ? <code>{preview}</code> : <span>{preview}</span>}
        </span>
        <ChevronRightIcon size={14} className="owlto-activity-chevron" />
      </summary>
      {item.kind === 'command' ? (
        <div className="owlto-activity-body">
          <span className="owlto-activity-heading">{t('activity.shell')}</span>
          <pre>
            <span aria-hidden>$ </span>
            {item.text}
          </pre>
          {item.detail ? <pre className="owlto-activity-output">{item.detail}</pre> : null}
          {running ? null : (
            <span className={`owlto-activity-result ${item.status}`}>
              {item.status === 'failed' ? <XIcon size={14} /> : <CheckIcon size={14} />}
              {t(item.status === 'failed' ? 'activity.failed' : 'activity.succeeded')}
            </span>
          )}
        </div>
      ) : (
        <div className="owlto-activity-body">
          {item.kind === 'files' && paths.length ? (
            <ul className="owlto-activity-paths">
              {paths.map((path) => (
                <li key={path}>
                  <FileLink path={path}>{path}</FileLink>
                </li>
              ))}
            </ul>
          ) : item.text ? (
            <div className="owlto-activity-content">{item.text}</div>
          ) : null}
          {item.detail ? <pre className="owlto-activity-output">{item.detail}</pre> : null}
        </div>
      )}
    </details>
  )
}
type RequestDecision = 'accept' | 'decline' | 'cancel'
/** Characters a request title can have and still fit on the card's one row. */
const LONG_REQUEST_TITLE = 56

export function RequestCard({
  request,
  sessionId,
  agent
}: {
  request: AgentRequest
  sessionId: string
  agent: string
}) {
  const { t } = useTranslation()
  const respond = useAppStore((s) => s.respond)
  const device = useScopeDevice()
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [pending, setPending] = useState<RequestDecision | null>(null)
  const isQuestion = request.kind === 'question'
  const answering = request.status === 'answering'
  const busy = pending !== null || answering
  // A long command gets its own block under the row instead of wrapping beside the buttons.
  const longTitle = request.title.length > LONG_REQUEST_TITLE || request.title.includes('\n')
  async function submit(decision: RequestDecision) {
    setPending(decision)
    try {
      await respond(
        {
          sessionId,
          requestId: request.id,
          decision,
          ...(isQuestion
            ? {
                answers: Object.fromEntries(
                  Object.entries(answers).map(([id, answer]) => [id, [answer]])
                )
              }
            : {})
        },
        device
      )
    } finally {
      setPending(null)
    }
  }
  const actions = (
    <div className="owlto-request-actions">
      <Button
        size="sm"
        type="submit"
        data-request-action="accept"
        pending={pending === 'accept' || (answering && pending === null)}
        disabled={busy || request.questions.some((q) => !answers[q.id]?.trim())}
      >
        {t(answering ? 'responsePending' : isQuestion ? 'continue' : 'approve')}
      </Button>
      <Button
        size="sm"
        variant="outline"
        pending={pending === 'decline' || pending === 'cancel'}
        disabled={busy}
        onClick={() => void submit(isQuestion ? 'cancel' : 'decline')}
      >
        {t(isQuestion ? 'cancel' : 'decline')}
      </Button>
    </div>
  )
  return (
    <form
      className="owlto-request"
      data-kind={request.kind}
      aria-label={t(isQuestion ? 'questionTitle' : 'approvalTitle', { agent })}
      onSubmit={(event) => {
        event.preventDefault()
        void submit('accept')
      }}
    >
      {isQuestion ? (
        <div className="owlto-request-head">
          <ShieldCheckIcon size={15} />
          <strong className="owlto-request-label">{t('questionTitle', { agent })}</strong>
        </div>
      ) : (
        <div className="owlto-request-head">
          <ShieldCheckIcon size={15} />
          <strong className="owlto-request-label">{t('approvalLabel')}</strong>
          <p className="owlto-request-subject">
            <span>{agent}</span>
            {request.title && !longTitle ? (
              <>
                <span aria-hidden> → </span>
                {request.kind === 'permissions' ? (
                  <span>{request.title}</span>
                ) : (
                  <code>{request.title}</code>
                )}
              </>
            ) : null}
          </p>
          {actions}
        </div>
      )}
      {!isQuestion && longTitle ? (
        <pre className="owlto-request-command">{request.title}</pre>
      ) : null}
      {isQuestion && request.title ? (
        <p className="owlto-request-subject">{request.title}</p>
      ) : null}
      {request.detail ? <p className="owlto-request-detail">{request.detail}</p> : null}
      {request.questions.map((question) => (
        <fieldset key={question.id}>
          <legend>{question.question}</legend>
          {question.options?.map((option) => (
            <label className="owlto-answer-option" key={option.label}>
              <input
                type="radio"
                name={request.id + question.id}
                value={option.label}
                checked={answers[question.id] === option.label}
                onChange={() =>
                  setAnswers((previous) => ({ ...previous, [question.id]: option.label }))
                }
              />
              <span>
                <strong>{option.label}</strong>
                <small>{option.description}</small>
              </span>
            </label>
          ))}
          <input
            className="owlto-answer-input"
            aria-label={question.question}
            type={question.isSecret ? 'password' : 'text'}
            autoComplete="off"
            placeholder={t(question.options?.length ? 'otherAnswer' : 'answer')}
            value={answers[question.id] ?? ''}
            onChange={(event) =>
              setAnswers((previous) => ({ ...previous, [question.id]: event.target.value }))
            }
          />
        </fieldset>
      ))}
      {isQuestion ? actions : null}
    </form>
  )
}
