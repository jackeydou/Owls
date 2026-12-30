import {
  type AgentProvider,
  projectTiers,
  providerSchema,
  tierAgents
} from '@owlto/sdk/shared/agents'
import type { Project, Router } from '@owlto/sdk/shared/app'
import { ATTACHED_CARD_LIMIT, type Card, type CardRef } from '@owlto/sdk/shared/cards'
import { MENTION_CHIP_LIMIT, type MentionChip } from '@owlto/sdk/shared/mentions'
import type { RouterWorker } from '@owlto/sdk/shared/router'
import { IconButton } from '@renderer/components/ui/icon-button'
import { CardsIcon, SearchIcon, XIcon } from '@renderer/components/ui/icons'
import type { Editor } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { type CSSProperties, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { OwlAvatar } from '../app/OwlAvatar'
import { agentConnection, isAgentReady, useAppStore } from '../app/store'
import { useCardsStore } from '../cards/store'
import { useViewingRemote, useViewingStore } from '../remote/viewing'
import { byRelevance, projectHue, workerTitle } from './activity'
import type { DraftAttachments } from './DraftAttachments'
import { DraftMarkdown } from './draft-markdown'
import './draft-markdown.css'
import { savedDraft, useDraftStore } from './drafts'
import { chipsIn, MentionNode } from './MentionChip'
import { ProjectIcon } from './ProjectIcon'
import { type DraftQuote, withQuotes } from './quotes'
import { isSendKeyEvent } from './send-key'
import { type SendTarget, useRouterStore } from './store'
import { WorkerDot } from './WorkerLink'

/** Mentions offer no notes while Notes are off. */
const NO_CARDS: Card[] = []

const MENTION = /(?:^|\s)@([^\s@]*)$/
/** Most options each kind shows at once; typing after `@` searches every one of them. */
const GROUP_SIZE = 4
/** Stands in for inline nodes when the text before the caret is searched for `@`. */
const LEAF = '￼'

/** What the draft names with `@`, each once, in the order first typed. */
function mentionedIn(editor: Editor): MentionChip[] {
  return chipsIn(editor).filter(
    (chip, index, all) => all.findIndex((m) => m.kind === chip.kind && m.id === chip.id) === index
  )
}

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
  const defaults = useAppStore((s) => s.settings.agentTiers)
  return useMemo(() => {
    // The agents in the project's tiers (or the app's), in the order they first appear.
    const tiers = projectTiers(project?.settings.agents ?? null, defaults)
    return tierAgents(tiers).filter((p) => ready.includes(p))
  }, [ready, project, defaults])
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
  const notesOn = useAppStore((s) => s.settings.features.notes)
  const allCards = useCardsStore((s) => s.cards)
  const cards = notesOn ? allCards : NO_CARDS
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
              // The single-thread inbox reaches every thread's workers.
              (router.inbox || w.routerId === router.id) &&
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

/** Quotes leave the draft only by their remove button or by sending, never by Backspace. */
export type DraftQuotes = {
  items: DraftQuote[]
  clear: () => void
}

/**
 * A message being written. Text goes to the thread's Router, creating the thread
 * on the first send, unless a worker is addressed: by `target` when the map or a
 * worker panel has one, or when the draft names exactly one worker with `@` and no
 * agent. `@` names workers, coding agents (the Router must start this message's
 * workers on one of them), notes, and projects, as chips where they were typed; a
 * new thread runs its workers in the first project its first message names, or in
 * `projectId`, and otherwise in the workspace folder.
 */
export function useRouterDraft({
  projectId,
  router,
  target,
  disabled = false,
  onThread,
  linkedCards,
  onSent,
  attachments,
  quotes,
  draftKey,
  manual = false,
  device
}: {
  projectId: string | null
  router: Router | undefined
  target?: RouterWorker | null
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
  /** A new thread is one of the user's own in Threads, not one the message router places. */
  manual?: boolean
  /**
   * The device a worker panel's worker runs on (null is this Mac), when the panel shows it
   * without moving the window there; left out, the message goes to the device the window shows.
   */
  device?: string | null
}) {
  const { t } = useTranslation()
  const { createThread, send, sending } = useRouterStore()
  const sendKey = useAppStore((s) => s.settings.sendKey)
  /** A thread made by a send that failed, so trying again does not leave another. */
  const created = useRef<Router | null>(null)
  // The draft left here last time, read once: the editor starts from it.
  const [saved] = useState(() => savedDraft(draftKey))
  const [empty, setEmpty] = useState(true)
  /** What the draft names with `@`, read from its chips after each edit. */
  const [mentioned, setMentioned] = useState<MentionChip[]>([])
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
  const allWorkers = useRouterStore((s) => s.workers)
  const namedWorkers = mentioned.flatMap((m) =>
    m.kind === 'worker' ? (allWorkers.find((w) => w.id === m.id) ?? []) : []
  )
  const namedAgents = mentioned.flatMap((m) =>
    m.kind === 'agent' && providerSchema.safeParse(m.id).success ? [m.id as AgentProvider] : []
  )
  // One worker and no agent: the message goes straight to that worker, as before. Anything
  // more goes to the Router, which passes the named workers their part.
  const addressed =
    target ?? (namedWorkers.length === 1 && !namedAgents.length ? namedWorkers[0] : null)
  const namedCards = mentioned.filter((m) => m.kind === 'card').map((m) => m.id)
  const cardCount = new Set([...cards.map((c) => c.id), ...namedCards]).size
  const query = dismissed || !trigger ? null : trigger.query
  // Notes stay on this Mac, so another device's Router is not offered them.
  const viewingRemote = useViewingRemote()
  const viewed = useViewingStore((s) => s.deviceId)
  const remote = device === undefined ? viewingRemote : device !== null
  // The projects `@` offers are the window's device's, not those of a worker shown from another.
  const foreign = device !== undefined && device !== viewed
  // Another device's Router dispatches on the agents connected there, which this Mac cannot see.
  const agents = useAgentChoices(router?.projectId ?? projectId)
  const options = useMentions(router, query, cards, remote ? [] : agents).filter(
    (option) =>
      // A worker panel already addresses its worker.
      !(target && (option.kind === 'worker' || option.kind === 'agent')) &&
      !(remote && option.kind === 'card') &&
      !(foreign && option.kind === 'project') &&
      !(option.kind === 'card' && cardCount >= ATTACHED_CARD_LIMIT) &&
      !mentioned.some((m) => `${m.kind}:${m.id}` === optionKey(option))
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
    extensions: [PlainText, MentionNode, DraftMarkdown],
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
      setMentioned(mentionedIn(editor))
      setEmpty(!editor.getText().trim())
      setTrigger(triggerAt(editor))
      setDismissed(false)
    },
    onSelectionUpdate: ({ editor }) => setTrigger(triggerAt(editor))
  })
  useEffect(() => {
    editor.setEditable(!sending && !disabled, false)
  }, [editor, sending, disabled])
  useEffect(() => {
    setEmpty(!editor.getText().trim())
    setMentioned(mentionedIn(editor))
  }, [editor])
  // biome-ignore lint/correctness/useExhaustiveDependencies: `edits` stands for the editor's content.
  useEffect(() => {
    if (!draftKey || editor.isDestroyed) return
    useDraftStore.getState().saveText(draftKey, {
      doc: editor.isEmpty ? null : editor.getJSON(),
      cards
    })
  }, [draftKey, editor, edits, cards])
  function pick(option: MentionOption) {
    if (!trigger) return
    const { id, label } =
      option.kind === 'project'
        ? { id: option.project.id, label: option.project.name }
        : option.kind === 'worker'
          ? { id: option.worker.id, label: workerTitle(option.worker) }
          : option.kind === 'agent'
            ? { id: option.agent, label: t(`agent.${option.agent}`) }
            : { id: option.card.id, label: option.card.title }
    editor
      .chain()
      .focus()
      .insertContentAt({ from: trigger.from, to: trigger.to }, [
        { type: 'mention', attrs: { kind: option.kind, id, label } },
        { type: 'text', text: ' ' }
      ])
      .run()
    setHighlight(0)
  }
  const files = attachments?.ready ?? []
  const waiting = attachments?.staging ?? false
  const quoted = quotes?.items ?? []
  async function submit() {
    const typed = editor.getText({ blockSeparator: '\n' }).trim()
    const message = withQuotes(quoted, typed)
    if ((!message && !files.length) || sending || waiting) return
    // A thread starts only on the device the window shows.
    if (!router && device !== undefined) return
    const chosen = router ? null : (mentioned.find((m) => m.kind === 'project')?.id ?? projectId)
    const current = router ?? created.current ?? (await createThread(chosen, manual))
    if (!current) return
    created.current = router ? null : current
    const cardIds = [...new Set([...cards.map((card) => card.id), ...namedCards])].slice(
      0,
      ATTACHED_CARD_LIMIT
    )
    // A worker picked by `target` is written to where its own conversation shows the message.
    const to: SendTarget | undefined = addressed
      ? { workerId: addressed.id, ...(target ? { origin: 'worker' as const } : {}) }
      : namedWorkers.length || namedAgents.length
        ? { agents: namedAgents, mentions: namedWorkers.map((w) => w.id) }
        : undefined
    const chips = chipsIn(editor).slice(0, MENTION_CHIP_LIMIT)
    if (await send(current.id, message, to, cardIds, files, chips, device)) {
      // The page may have closed while the message went out; the kept draft goes either way.
      attachments?.clear()
      if (draftKey) useDraftStore.getState().clear(draftKey)
      if (!editor.isDestroyed) editor.commands.clearContent(true)
      setMentioned([])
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
    if (event.key === 'Backspace' && editor.isEmpty && cards.length) {
      setCards((list) => list.slice(0, -1))
      return true
    }
    if (event.key === 'Backspace' && editor.isEmpty && attachments?.files.length) {
      attachments.removeLast()
      return true
    }
    if (isSendKeyEvent(sendKey, event) && !event.isComposing) {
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
