import { IconButton } from '@renderer/components/ui/icon-button'
import { CardsIcon, SearchIcon, XIcon } from '@renderer/components/ui/icons'
import { type Editor, Node } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { type CSSProperties, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { type AgentProvider, allowedAgents, providerSchema } from '../../../shared/agents'
import type { Project, Router } from '../../../shared/app'
import { ATTACHED_CARD_LIMIT, type Card, type CardRef } from '../../../shared/cards'
import type { RouterWorker } from '../../../shared/router'
import { OwlAvatar } from '../app/OwlAvatar'
import { agentConnection, isAgentReady, useAppStore } from '../app/store'
import { useCardsStore } from '../cards/store'
import { useViewingRemote } from '../remote/viewing'
import { byRelevance, projectHue, workerTitle } from './activity'
import type { DraftAttachments } from './DraftAttachments'
import { DraftMarkdown } from './draft-markdown'
import './draft-markdown.css'
import { savedDraft, useDraftStore } from './drafts'
import { ProjectIcon } from './ProjectIcon'
import { type DraftQuote, withQuotes } from './quotes'
import { useRouterStore } from './store'
import { WorkerDot } from './WorkerLink'

const MENTION = /(?:^|\s)@([^\s@]*)$/
/** Most options each kind shows at once; typing after `@` searches every one of them. */
const GROUP_SIZE = 4
/** Stands in for inline nodes when the text before the caret is searched for `@`. */
const LEAF = '￼'

/**
 * A project named in the draft. It reads as `@name` in the message, and the first
 * one in a new thread's first message becomes that thread's project.
 */
const ProjectMention = Node.create({
  name: 'projectMention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el) => el.getAttribute('data-project') },
      label: { default: '', parseHTML: (el) => el.getAttribute('data-label') ?? '' }
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-project]' }]
  },
  renderHTML({ node }) {
    return [
      'span',
      { class: 'router-mention', 'data-project': node.attrs.id, 'data-label': node.attrs.label },
      `@${node.attrs.label}`
    ]
  },
  renderText({ node }) {
    return `@${node.attrs.label}`
  }
})

/**
 * Plain text only: a message is sent as the Markdown typed, so the document holds no rich
 * formatting. DraftMarkdown styles that Markdown as you write.
 */
const PlainText = StarterKit.configure({
  blockquote: false,
  bold: false,
  bulletList: false,
  code: false,
  codeBlock: false,
  dropcursor: false,
  gapcursor: false,
  heading: false,
  horizontalRule: false,
  italic: false,
  listItem: false,
  listKeymap: false,
  link: false,
  orderedList: false,
  strike: false,
  underline: false,
  trailingNode: false
})

export type MentionOption =
  | { kind: 'project'; project: Project }
  | { kind: 'worker'; worker: RouterWorker }
  | { kind: 'card'; card: Card }
  /** A coding agent the Router must dispatch this message's workers on. */
  | { kind: 'agent'; agent: AgentProvider }

const optionKey = (option: MentionOption) =>
  option.kind === 'project'
    ? `project:${option.project.id}`
    : option.kind === 'worker'
      ? `worker:${option.worker.id}`
      : option.kind === 'agent'
        ? `agent:${option.agent}`
        : `card:${option.card.id}`

/** The `@query` the caret is in, as a range of the document. */
type Trigger = { query: string; from: number; to: number }

function triggerAt(editor: Editor): Trigger | null {
  const { selection } = editor.state
  if (!selection.empty) return null
  const { $from } = selection
  // A line break counts as whitespace, so `@` at the start of a new line opens the menu.
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, (node) =>
    node.type.name === 'hardBreak' ? '\n' : LEAF
  )
  const match = MENTION.exec(before)
  if (!match) return null
  return { query: match[1], from: $from.pos - match[1].length - 1, to: $from.pos }
}

function firstProject(editor: Editor): string | null {
  let found: string | null = null
  editor.state.doc.descendants((node) => {
    if (found) return false
    if (node.type.name === 'projectMention' && typeof node.attrs.id === 'string')
      found = node.attrs.id
    return !found
  })
  return found
}

/**
 * The connected coding agents a message may pick. In a thread or a draft that already has
 * a project, only the agents that project lets take its tasks.
 */
function useAgentChoices(projectId: string | null): AgentProvider[] {
  const ready = useAppStore(
    useShallow((s) => providerSchema.options.filter((p) => isAgentReady(agentConnection(s, p))))
  )
  const project = useAppStore((s) =>
    projectId ? s.projects.find((p) => p.id === projectId) : undefined
  )
  return useMemo(() => {
    const agents = project?.settings.agents
    if (!agents) return ready
    // The project's own order, so its preferred agent comes first.
    return allowedAgents(agents).filter((p) => ready.includes(p))
  }, [ready, project])
}

function useMentions(
  router: Router | undefined,
  query: string | null,
  attached: CardRef[],
  agents: AgentProvider[]
): MentionOption[] {
  const { t } = useTranslation()
  const workers = useRouterStore((s) => s.workers)
  const projects = useAppStore((s) => s.projects)
  const cards = useCardsStore((s) => s.cards)
  return useMemo(() => {
    if (query === null) return []
    const needle = query.toLocaleLowerCase()
    const agentOptions: MentionOption[] = agents
      .filter(
        (agent) =>
          agent.includes(needle) || t(`agent.${agent}`).toLocaleLowerCase().includes(needle)
      )
      .map((agent) => ({ kind: 'agent', agent }))
    const projectOptions: MentionOption[] = projects
      .filter((p) => p.name.toLocaleLowerCase().includes(needle))
      .slice(0, GROUP_SIZE)
      .map((project) => ({ kind: 'project', project }))
    const workerOptions: MentionOption[] = router
      ? workers
          .filter(
            (w) =>
              w.routerId === router.id &&
              w.status !== 'removed' &&
              (workerTitle(w).toLocaleLowerCase().includes(needle) || w.id.includes(needle))
          )
          .sort(byRelevance)
          .slice(0, GROUP_SIZE)
          .map((worker) => ({ kind: 'worker', worker }))
      : []
    const matching = cards.filter(
      (card) =>
        !attached.some((a) => a.id === card.id) &&
        (card.title.toLocaleLowerCase().includes(needle) ||
          card.tags.some((tag) => tag.toLocaleLowerCase().includes(needle)))
    )
    const cardOptions: MentionOption[] = matching
      .slice(0, GROUP_SIZE)
      .map((card) => ({ kind: 'card', card }))
    // In a thread, its workers come first: they are what `@` usually addresses there.
    // The agents follow, for a new task that must run on one of them.
    return [
      ...workerOptions,
      ...agentOptions.slice(0, GROUP_SIZE),
      ...cardOptions,
      ...projectOptions
    ]
  }, [workers, projects, cards, attached, router, query, agents, t])
}

export type DraftQuotes = {
  items: DraftQuote[]
  clear: () => void
  removeLast: () => void
}

/**
 * A message being written. Text goes to the thread's Router, creating the thread
 * on the first send, unless a worker is addressed, by `@` here or by `target`
 * when the map has one selected. `@` also picks a coding agent, which the Router
 * must start this message's workers on, and names projects; a new thread runs its
 * workers in the first project its first message names, or in `projectId`, and
 * otherwise in the workspace folder.
 */
export function useRouterDraft({
  projectId,
  router,
  target,
  isSendKey,
  disabled = false,
  onThread,
  linkedCards,
  onSent,
  attachments,
  quotes,
  draftKey
}: {
  projectId: string | null
  router: Router | undefined
  target?: RouterWorker | null
  isSendKey: (event: KeyboardEvent) => boolean
  disabled?: boolean
  /** Told which thread took the first message of a new one. */
  onThread?: (threadId: string) => void
  /** Cards that follow a selection elsewhere, such as a board's; they replace the attached ones. */
  linkedCards?: CardRef[]
  /** Told when a message went out. */
  onSent?: () => void
  /** Files the draft carries, for a message to a worker; pasting or dropping files adds them. */
  attachments?: DraftAttachments
  /** Passages of the thread the message quotes; they go out ahead of its text. */
  quotes?: DraftQuotes
  /** Where the unsent draft is kept, so it survives leaving the page; none keeps nothing. */
  draftKey?: string
}) {
  const { createThread, send, sending } = useRouterStore()
  /** A thread made by a send that failed, so trying again does not leave another. */
  const created = useRef<Router | null>(null)
  // The draft left here last time, read once: the editor starts from it.
  const [saved] = useState(() => savedDraft(draftKey))
  const [empty, setEmpty] = useState(true)
  const [mention, setMention] = useState<RouterWorker | null>(() => {
    const id = saved?.mentionId
    return id ? (useRouterStore.getState().workers.find((w) => w.id === id) ?? null) : null
  })
  const [agent, setAgent] = useState<AgentProvider | null>(() => saved?.agent ?? null)
  // Cards sent here from the library join the draft; the store hands them over once.
  const [cards, setCards] = useState<CardRef[]>(() => {
    const pending = useCardsStore.getState().pendingCards
    if (pending.length) useCardsStore.getState().setPending([])
    const kept = saved?.cards ?? []
    const added = pending.filter((card) => !kept.some((c) => c.id === card.id))
    return [...kept, ...added].slice(0, ATTACHED_CARD_LIMIT)
  })
  /** Bumped on each edit, so the draft is saved once the render settles. */
  const [edits, setEdits] = useState(0)
  const linkedKey = linkedCards?.map((c) => c.id).join(' ')
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows the linked ids, not the array's identity.
  useEffect(() => {
    if (linkedCards) setCards(linkedCards)
  }, [linkedKey])
  const [trigger, setTrigger] = useState<Trigger | null>(null)
  const [highlight, setHighlight] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const addressed = target ?? mention
  const query = dismissed || !trigger ? null : trigger.query
  // Notes stay on this Mac, so another device's Router is not offered them.
  const remote = useViewingRemote()
  // Another device's Router dispatches on the agents connected there, which this Mac cannot see.
  const agents = useAgentChoices(router?.projectId ?? projectId)
  const options = useMentions(router, query, cards, remote ? [] : agents).filter(
    (option) =>
      !(addressed && (option.kind === 'worker' || option.kind === 'agent')) &&
      !(agent && option.kind === 'agent') &&
      !(remote && option.kind === 'card')
  )
  // ProseMirror keeps the props it was made with; the key handler reads the latest render.
  const keyDown = useRef<(event: KeyboardEvent) => boolean>(() => false)
  const takeFiles = useRef<(files: File[]) => boolean>(() => false)
  takeFiles.current = (files) => {
    if (!attachments || !files.length || remote) return false
    attachments.add(files)
    return true
  }
  const editor = useEditor({
    extensions: [PlainText, ProjectMention, DraftMarkdown],
    content: saved?.doc ?? undefined,
    autofocus: 'end',
    editorProps: {
      attributes: { class: 'router-draft-input', role: 'textbox', 'aria-multiline': 'true' },
      handleKeyDown: (_view, event) => keyDown.current(event),
      handlePaste: (_view, event) => takeFiles.current([...(event.clipboardData?.files ?? [])]),
      handleDrop: (_view, event) => takeFiles.current([...(event.dataTransfer?.files ?? [])])
    },
    onUpdate: ({ editor }) => {
      setEdits((n) => n + 1)
      setEmpty(!editor.getText().trim())
      setTrigger(triggerAt(editor))
      setDismissed(false)
    },
    onSelectionUpdate: ({ editor }) => setTrigger(triggerAt(editor))
  })
  useEffect(() => {
    editor.setEditable(!sending && !disabled, false)
  }, [editor, sending, disabled])
  useEffect(() => setEmpty(!editor.getText().trim()), [editor])
  // biome-ignore lint/correctness/useExhaustiveDependencies: `edits` stands for the editor's content.
  useEffect(() => {
    if (!draftKey || editor.isDestroyed) return
    useDraftStore.getState().saveText(draftKey, {
      doc: editor.isEmpty ? null : editor.getJSON(),
      mentionId: mention?.id ?? null,
      agent,
      cards
    })
  }, [draftKey, editor, edits, mention, agent, cards])
  function pick(option: MentionOption) {
    if (!trigger) return
    const range = { from: trigger.from, to: trigger.to }
    if (option.kind === 'worker') {
      editor.chain().focus().deleteRange(range).run()
      // A worker takes the message itself, so no agent is left to pick.
      setMention(option.worker)
      setAgent(null)
    } else if (option.kind === 'agent') {
      editor.chain().focus().deleteRange(range).run()
      setAgent(option.agent)
    } else if (option.kind === 'card') {
      editor.chain().focus().deleteRange(range).run()
      const { id, title } = option.card
      setCards((list) =>
        list.length >= ATTACHED_CARD_LIMIT || list.some((c) => c.id === id)
          ? list
          : [...list, { id, title }]
      )
    } else {
      const { id, name } = option.project
      editor
        .chain()
        .focus()
        .insertContentAt(range, [
          { type: 'projectMention', attrs: { id, label: name } },
          { type: 'text', text: ' ' }
        ])
        .run()
    }
    setHighlight(0)
  }
  const files = attachments?.ready ?? []
  const waiting = attachments?.staging ?? false
  const quoted = quotes?.items ?? []
  async function submit() {
    const typed = editor.getText({ blockSeparator: '\n' }).trim()
    const message = withQuotes(quoted, typed)
    if ((!message && !files.length) || sending || waiting) return
    const chosen = router ? null : (firstProject(editor) ?? projectId)
    const current = router ?? created.current ?? (await createThread(chosen))
    if (!current) return
    created.current = router ? null : current
    const cardIds = cards.map((card) => card.id)
    const to = addressed ? { workerId: addressed.id } : agent ? { agent } : undefined
    if (await send(current.id, message, to, cardIds, files)) {
      // The page may have closed while the message went out; the kept draft goes either way.
      attachments?.clear()
      if (draftKey) useDraftStore.getState().clear(draftKey)
      if (!editor.isDestroyed) editor.commands.clearContent(true)
      setMention(null)
      setAgent(null)
      setCards([])
      quotes?.clear()
      onSent?.()
      created.current = null
      if (!router) onThread?.(current.id)
    }
  }
  keyDown.current = (event) => {
    if (options.length) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
      if (step) {
        event.preventDefault()
        setHighlight((i) => (i + step + options.length) % options.length)
        return true
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault()
        pick(options[Math.min(highlight, options.length - 1)])
        return true
      }
    }
    if (query !== null && event.key === 'Escape') {
      event.stopPropagation()
      setDismissed(true)
      return true
    }
    if (event.key === 'Backspace' && editor.isEmpty && mention) {
      setMention(null)
      return true
    }
    if (event.key === 'Backspace' && editor.isEmpty && agent && !target) {
      setAgent(null)
      return true
    }
    if (event.key === 'Backspace' && editor.isEmpty && cards.length) {
      setCards((list) => list.slice(0, -1))
      return true
    }
    if (event.key === 'Backspace' && editor.isEmpty && quoted.length) {
      quotes?.removeLast()
      return true
    }
    if (event.key === 'Backspace' && editor.isEmpty && attachments?.files.length) {
      attachments.removeLast()
      return true
    }
    if (isSendKey(event) && !event.isComposing) {
      event.preventDefault()
      void submit()
      return true
    }
    return false
  }
  return {
    editor,
    empty,
    /** Something to send, with every attached file ready. */
    canSend: (!empty || files.length > 0 || quoted.length > 0) && !waiting && !sending,
    sending,
    addressed,
    options,
    /** The text after `@` while the menu is open; null while it is closed. */
    query,
    highlight,
    pick,
    submit,
    clearMention: () => setMention(null),
    /** The agent picked for this message's workers; never set while a worker is addressed. */
    agent: addressed ? null : agent,
    clearAgent: () => setAgent(null),
    cards,
    removeCard: (cardId: string) => setCards((list) => list.filter((c) => c.id !== cardId))
  }
}

/** The draft's text field. The placeholder shows while it is empty. */
export function DraftInput({
  editor,
  empty,
  label,
  placeholder
}: {
  editor: Editor
  empty: boolean
  label: string
  placeholder?: string
}) {
  useEffect(() => {
    const dom = editor.view.dom
    dom.setAttribute('aria-label', label)
    if (placeholder && empty) dom.setAttribute('data-placeholder', placeholder)
    else dom.removeAttribute('data-placeholder')
  }, [editor, label, placeholder, empty])
  return <EditorContent editor={editor} className="router-draft" />
}

/** Runs of options of one kind, in menu order; each gets its own heading. */
function mentionGroups(options: MentionOption[]) {
  const groups: {
    kind: MentionOption['kind']
    items: { option: MentionOption; index: number }[]
  }[] = []
  options.forEach((option, index) => {
    const last = groups.at(-1)
    if (last?.kind === option.kind) last.items.push({ option, index })
    else groups.push({ kind: option.kind, items: [{ option, index }] })
  })
  return groups
}

export function MentionMenu({
  options,
  query,
  highlight,
  onPick
}: {
  options: MentionOption[]
  query: string | null
  highlight: number
  onPick: (option: MentionOption) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  // Arrow keys move the highlight from the editor, so the list follows it.
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [highlight, query])
  if (query === null) return null
  return (
    <div className="router-mentions">
      {/* Mirrors what follows `@`: the caret stays in the editor, where typing searches. */}
      <div className={`router-mentions-search${query ? '' : ' empty'}`} aria-hidden="true">
        <SearchIcon size={14} />
        <span>{query || t('router.mentionSearch')}</span>
      </div>
      {!options.length ? (
        <p className="router-mentions-none" role="status">
          {t('router.mentionNone')}
        </p>
      ) : null}
      <div
        ref={list}
        className="router-mentions-list"
        role="listbox"
        aria-label={t('router.mentions')}
        hidden={!options.length}
      >
        {mentionGroups(options).map((group) => (
          // biome-ignore lint/a11y/useSemanticElements: an ARIA group of options inside a listbox; a fieldset groups form controls.
          <div
            key={group.kind}
            role="group"
            className="router-mentions-group"
            aria-labelledby={`${id}-${group.kind}`}
          >
            <div className="router-mentions-head" id={`${id}-${group.kind}`} role="presentation">
              {t(`router.mentionGroup.${group.kind}`)}
            </div>
            {group.items.map(({ option, index }) => (
              <button
                type="button"
                role="option"
                aria-selected={index === highlight}
                key={optionKey(option)}
                style={
                  option.kind === 'project'
                    ? ({
                        '--owl-c': projectHue(option.project.id, option.project.settings.color)
                      } as CSSProperties)
                    : undefined
                }
                onPointerDown={(event) => {
                  // Keeps focus and the caret in the editor.
                  event.preventDefault()
                  onPick(option)
                }}
              >
                {option.kind === 'worker' ? (
                  <>
                    <WorkerDot worker={option.worker} />
                    <span>{workerTitle(option.worker)}</span>
                  </>
                ) : option.kind === 'agent' ? (
                  <>
                    <OwlAvatar speaker={option.agent} />
                    <span>{t(`agent.${option.agent}`)}</span>
                  </>
                ) : option.kind === 'card' ? (
                  <>
                    <CardsIcon size={15} className="router-mention-card" />
                    <span>{option.card.title}</span>
                  </>
                ) : (
                  <>
                    <ProjectIcon project={option.project} />
                    <span>{option.project.name}</span>
                  </>
                )}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export function DraftTarget({ worker, onClear }: { worker: RouterWorker; onClear: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="router-target">
      <WorkerDot worker={worker} />
      <span>{workerTitle(worker)}</span>
      <IconButton
        size="sm"
        label={t('router.clearTarget', { title: workerTitle(worker) })}
        icon={<XIcon size={14} />}
        onClick={onClear}
      />
    </div>
  )
}

/** The coding agent a draft picked for its workers, removable like an addressed worker. */
export function DraftAgent({ agent, onClear }: { agent: AgentProvider; onClear: () => void }) {
  const { t } = useTranslation()
  const name = t(`agent.${agent}`)
  return (
    <div className="router-target router-target-agent">
      <OwlAvatar speaker={agent} />
      <span>{t('router.pickedAgent', { agent: name })}</span>
      <IconButton
        size="sm"
        label={t('router.clearAgent', { agent: name })}
        icon={<XIcon size={14} />}
        onClick={onClear}
      />
    </div>
  )
}

/** The cards a draft carries, each removable. They go with the message as reference material. */
export function DraftCards({
  cards,
  onRemove
}: {
  cards: CardRef[]
  onRemove: (cardId: string) => void
}) {
  const { t } = useTranslation()
  if (!cards.length) return null
  return (
    <ul className="router-draft-cards" aria-label={t('cards.attached')}>
      {cards.map((card) => (
        <li key={card.id}>
          <CardsIcon size={13} />
          <span>{card.title}</span>
          <IconButton
            size="sm"
            label={t('cards.detach', { title: card.title })}
            icon={<XIcon size={12} />}
            onClick={() => onRemove(card.id)}
          />
        </li>
      ))}
    </ul>
  )
}
