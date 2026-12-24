import { randomBytes } from 'node:crypto'
import type { z } from 'zod'
import type { Project } from '../../shared/app.js'
import {
  ATTACHED_TEXT_LIMIT,
  type AttachedCard,
  type Board,
  type boardSaveSchema,
  CARD_BODY_LIMIT,
  type Card,
  type CardLibrary,
  type CardRemoveRefusal,
  type CardRemoveResult,
  type CardRetagResult,
  type CardSource,
  type cardCaptureSchema,
  type cardRetagSchema,
  type cardSaveSchema
} from '../../shared/cards.js'
import { findByTitle, noteLinkIds, titleKey, wikiLinkTitles } from '../../shared/note-links.js'
import { OwltoError } from '../app/errors.js'
import {
  checkNoteAssetFiles,
  type NoteAssetEntry,
  type NoteAssetFile,
  NoteAssets
} from './note-assets.js'
import type { CardStore, DeleteTarget } from './store.js'

type CardSaveInput = z.infer<typeof cardSaveSchema>
type CardRetagInput = z.infer<typeof cardRetagSchema>
type CardCaptureInput = z.infer<typeof cardCaptureSchema>
type BoardSaveInput = z.infer<typeof boardSaveSchema>
/** The frozen text of a thread message or worker result, and where it came from. */
export type CapturedContent = { text: string; source: CardSource }
/** A note an agent saves: its text, the thread's project, and where it was saved from. */
export type AgentNoteInput = {
  title: string
  body: string
  tags: string[]
  projectId: string | null
  source: CardSource
  /** Files for the note's assets folder, such as a page a `::html` line shows. */
  files?: NoteAssetFile[]
}

/** An agent's change to an existing note; fields left out stay as they are. */
export type AgentNoteEdit = {
  id: string
  title?: string
  /** The whole new body. */
  body?: string
  /** Find-and-replace changes to the body, applied in order. */
  edits?: { oldText: string; newText: string; replaceAll?: boolean }[]
  tags?: string[]
  /** Files to write into the note's assets folder, replacing ones of the same path. */
  files?: NoteAssetFile[]
}

/** What an agent asks list_notes for; every filter given must match. */
export type AgentNoteQuery = {
  /** A tag the note must carry, compared without case. */
  tag?: string
  /** Words that must each appear in the note's title, tags, or body, compared without case. */
  query?: string
  /** Most notes to return. */
  limit: number
}
/** A note as list_notes shows it: no body. */
export type AgentNoteSummary = {
  noteId: string
  title: string
  tags: string[]
  created: string
  updated: string
}
/** A whole note as read_note shows it, with the files beside it. */
export type AgentNoteRead = AgentNoteSummary & {
  body: string
  /** The note's own files, such as a page a `::html` line shows. */
  files: NoteAssetEntry[]
  /** More files exist than are listed. */
  filesTruncated?: true
  /** The text of the files asked for, in the order asked. */
  contents?: { path: string; content: string; truncated?: true }[]
  /** Notes this note links to, in the order the body first links them. */
  links: AgentNoteLink[]
  /** Notes whose bodies link to this one, newest change first. */
  linkedFrom: AgentNoteLink[]
}
/** A linked note as read_note names it; `missing` when no live note has that id or title. */
export type AgentNoteLink =
  | { noteId: string; title: string }
  | { noteId: string; missing: true }
  | { title: string; missing: true }

/** Most tags list_notes names, so a huge tag list cannot crowd the model's context. */
const AGENT_TAG_LIMIT = 100

/** Every tag on the notes with how many notes carry it, most used first, then by name. */
export function tagCounts(cards: Card[]): { tag: string; notes: number }[] {
  const counts = new Map<string, number>()
  for (const card of cards) for (const tag of card.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...counts]
    .map(([tag, notes]) => ({ tag, notes }))
    .sort((a, b) => b.notes - a.notes || a.tag.localeCompare(b.tag))
}

/**
 * An agent's tags in the spelling the user's notes already use, so "agent" files a note
 * under an existing "Agent" instead of starting a near-duplicate tag. Deduplicated and sorted.
 */
function reuseTags(tags: string[], existing: Card[]): string[] {
  const known = new Map<string, string>()
  for (const card of existing)
    for (const tag of card.tags) {
      const key = tag.toLocaleLowerCase()
      if (!known.has(key)) known.set(key, tag)
    }
  const spelled = tags.map((tag) => known.get(tag.toLocaleLowerCase()) ?? tag)
  return [...new Set(spelled)].sort((a, b) => a.localeCompare(b))
}

const summary = (card: Card): AgentNoteSummary => ({
  noteId: card.id,
  title: card.title,
  tags: card.tags,
  created: card.createdAt,
  updated: card.updatedAt
})

/** A note's links both ways, for read_note. */
function noteLinks(card: Card, live: Card[]): Pick<AgentNoteRead, 'links' | 'linkedFrom'> {
  const byId = new Map(live.map((other) => [other.id, other]))
  const links: AgentNoteLink[] = noteLinkIds(card.body).map((noteId) => {
    const target = byId.get(noteId)
    return target ? { noteId, title: target.title } : { noteId, missing: true as const }
  })
  for (const title of wikiLinkTitles(card.body)) {
    const target = findByTitle(live, title)
    if (!target) links.push({ title, missing: true })
    else if (!links.some((link) => 'noteId' in link && link.noteId === target.id))
      links.push({ noteId: target.id, title: target.title })
  }
  const key = titleKey(card.title)
  const linkedFrom = live
    .filter(
      (other) =>
        other.id !== card.id &&
        (noteLinkIds(other.body).includes(card.id) ||
          wikiLinkTitles(other.body).some(
            (title) => titleKey(title) === key && findByTitle(live, title)?.id === card.id
          ))
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
    .map((other) => ({ noteId: other.id, title: other.title }))
  return { links, linkedFrom }
}

/** A refusal names one kind of problem; the first kind found here is the one reported. */
const REFUSAL_ORDER: CardRemoveRefusal[] = ['missing', 'not_downloaded', 'changed']
const errnoCode = (error: unknown): string | null => {
  const code = (error as NodeJS.ErrnoException | null)?.code
  return typeof code === 'string' && /^E[A-Z]+$/.test(code) ? code : null
}
/** A file system error as only its code, such as EACCES: its message holds the file path. */
function withoutPaths(error: unknown): unknown {
  const code = errnoCode(error)
  return code ? new OwltoError('native_error', code) : error
}

const invalidEdit = (message: string) => new OwltoError('invalid_request', message)
const count = (text: string, part: string) => text.split(part).length - 1

/**
 * Applies find-and-replace edits to a note body, all or none. Each edit sees the result of
 * the ones before it; one whose text is missing, or found more than once without
 * replaceAll, fails the whole set.
 */
export function applyNoteEdits(body: string, edits: NonNullable<AgentNoteEdit['edits']>): string {
  return edits.reduce((text, edit, index) => {
    const label = edits.length > 1 ? `Edit ${index + 1}: ` : ''
    const found = count(text, edit.oldText)
    if (found === 0) throw invalidEdit(`${label}oldText was not found in the note.`)
    if (found > 1 && !edit.replaceAll)
      throw invalidEdit(
        `${label}oldText occurs ${found} times in the note. Add surrounding text to make it unique, or set replaceAll.`
      )
    return edit.replaceAll
      ? text.split(edit.oldText).join(edit.newText)
      : text.replace(edit.oldText, () => edit.newText)
  }, body)
}

const newId = (prefix: string) => `${prefix}_${randomBytes(6).toString('hex')}`
const missingCard = () => new OwltoError('request_unavailable', 'This note no longer exists.')
const missingBoard = () => new OwltoError('request_unavailable', 'This board no longer exists.')

/**
 * The user's notes (cards internally) and boards. Notes are Markdown files; see
 * `CardStore`. Agents find and read notes through list_notes and read_note, which read
 * the folder in this process (the app holds the iCloud folder's access; a worker's shell
 * may not), and see a frozen copy of a note the user attaches to a message.
 */
export class CardService {
  constructor(
    private readonly deps: {
      store: CardStore
      projects: () => Project[]
      /** Reads a thread message or worker result; throws when it is gone. */
      content: (source: CardCaptureInput['source']) => CapturedContent
      changed: () => void
      /** Moves a file to the Trash, as Finder does; the app passes Electron's `shell.trashItem`. */
      trash: (path: string) => Promise<void>
      now?: () => Date
    }
  ) {
    this.assets = new NoteAssets(() => this.deps.store.folder)
  }
  /** Each note's files besides its Markdown, served to sandboxed frames. */
  private readonly assets: NoteAssets
  private stopWatching: (() => void) | null = null
  private now(): string {
    return (this.deps.now?.() ?? new Date()).toISOString()
  }
  /** The folder holding one Markdown file per note. */
  folder(): string {
    return this.deps.store.folder
  }
  /** Picks up notes added, edited, or deleted in the notes folder by other apps. */
  watch(): void {
    this.stopWatching ??= this.deps.store.watch(() => this.deps.changed())
  }
  close(): void {
    this.stopWatching?.()
    this.stopWatching = null
  }
  /**
   * Moves the notes to `folder`: stops watching, runs `transfer` (which brings the files
   * over), reads the new folder, and watches it. Not watching meanwhile keeps the files
   * leaving the old folder from reading as deleted notes. Refuses while a delete runs.
   */
  relocate<T>(folder: string, transfer: () => T): T {
    // A delete holds paths in the current folder; callers wait for it with `whenIdle`.
    if (this.removal) throw new OwltoError('busy', 'Notes are being deleted. Try again shortly.')
    const watching = this.stopWatching !== null
    this.close()
    try {
      const result = transfer()
      this.deps.store.relocate(folder)
      return result
    } finally {
      this.deps.store.scan()
      if (watching) this.watch()
      this.deps.changed()
    }
  }
  library(): CardLibrary {
    try {
      return this.readLibrary()
    } catch (error) {
      throw withoutPaths(error)
    }
  }
  private readLibrary(): CardLibrary {
    const cards = this.deps.store.cards()
    const live = new Set(cards.map((card) => card.id))
    // A note deleted while the app was closed may still sit on a board.
    const boards = this.deps.store.boards().map((board) => ({
      ...board,
      placements: board.placements.filter((p) => live.has(p.cardId))
    }))
    return { cards, boards }
  }
  /** Answers the note asset protocol: a live note's own files. */
  serveAsset(request: { url: string; method: string }): Promise<Response> {
    return this.assets.respond(request, (id) => this.deps.store.card(id)?.status === 'active')
  }
  /** Where a live note's Markdown file is, to show it in Finder. */
  filePath(id: string): string {
    this.liveCard(id)
    const path = this.deps.store.filePath(id)
    if (!path) throw missingCard()
    return path
  }
  save(input: CardSaveInput): Card {
    const projectId = this.projectId(input.projectId)
    const now = this.now()
    const fields = { title: input.title, body: input.body, tags: input.tags, projectId }
    const card =
      input.action === 'add'
        ? this.deps.store.putCard({
            id: newId('c'),
            ...fields,
            status: 'active',
            source: null,
            createdAt: now,
            updatedAt: now
          })
        : this.deps.store.putCard({ ...this.liveCard(input.id), ...fields, updatedAt: now })
    this.deps.changed()
    return card
  }
  capture(input: CardCaptureInput): Card {
    const projectId = this.projectId(input.projectId)
    const content = this.deps.content(input.source)
    const now = this.now()
    const card = this.deps.store.putCard({
      id: newId('c'),
      title: input.title,
      body: content.text,
      tags: input.tags,
      projectId,
      status: 'active',
      source: content.source,
      createdAt: now,
      updatedAt: now
    })
    this.deps.changed()
    return card
  }
  /**
   * Adds a note an agent wrote through its save_note tool. A project removed
   * since the thread started files the note under no project instead of failing.
   */
  addFromAgent(input: AgentNoteInput): Card {
    const projectId =
      input.projectId && this.deps.projects().some((project) => project.id === input.projectId)
        ? input.projectId
        : null
    const files = input.files ?? []
    checkNoteAssetFiles(files)
    const now = this.now()
    const card = this.deps.store.putCard({
      id: newId('c'),
      title: input.title,
      body: input.body,
      tags: reuseTags(input.tags, this.activeCards()),
      projectId,
      status: 'active',
      source: input.source,
      createdAt: now,
      updatedAt: now
    })
    try {
      this.assets.write(card.id, files)
    } finally {
      this.deps.changed()
    }
    return card
  }
  /**
   * Changes a note an agent edits through its edit_note tool. The note keeps its
   * source and project; only the fields given change.
   */
  editFromAgent(input: AgentNoteEdit): Card {
    if (input.body !== undefined && input.edits)
      throw invalidEdit('Give either body or edits, not both.')
    if (
      input.title === undefined &&
      input.body === undefined &&
      !input.edits &&
      input.tags === undefined &&
      !input.files?.length
    )
      throw invalidEdit('Give at least one of title, body, edits, tags, or files to change.')
    const card = this.liveCard(input.id)
    const files = input.files ?? []
    checkNoteAssetFiles(files)
    const body = input.edits ? applyNoteEdits(card.body, input.edits) : (input.body ?? card.body)
    if (body.length > CARD_BODY_LIMIT)
      throw invalidEdit(`The edited note would be longer than ${CARD_BODY_LIMIT} characters.`)
    const updated = this.deps.store.putCard({
      ...card,
      title: input.title ?? card.title,
      body,
      tags: input.tags
        ? reuseTags(
            input.tags,
            this.activeCards().filter((other) => other.id !== card.id)
          )
        : card.tags,
      updatedAt: this.now()
    })
    try {
      this.assets.write(updated.id, files)
    } finally {
      this.deps.changed()
    }
    return updated
  }
  /** Notes for an agent's list_notes: newest change first, filtered, cut at `limit`. */
  listForAgent(input: AgentNoteQuery): {
    total: number
    notes: AgentNoteSummary[]
    tags: { tag: string; notes: number }[]
  } {
    const tag = input.tag?.trim().toLocaleLowerCase()
    const words = (input.query ?? '').toLocaleLowerCase().split(/\s+/).filter(Boolean)
    let cards: Card[]
    try {
      cards = this.deps.store.cards().filter((card) => card.status === 'active')
    } catch (error) {
      throw withoutPaths(error)
    }
    const matched = cards.filter((card) => {
      if (tag && !card.tags.some((t) => t.toLocaleLowerCase() === tag)) return false
      if (!words.length) return true
      const text = [card.title, ...card.tags, card.body].join('\n').toLocaleLowerCase()
      return words.every((word) => text.includes(word))
    })
    return {
      total: matched.length,
      notes: matched.slice(0, input.limit).map(summary),
      tags: tagCounts(cards).slice(0, AGENT_TAG_LIMIT)
    }
  }
  /** A whole note for an agent's read_note, with its files listed and those asked for read. */
  readForAgent(id: string, paths: string[] = []): AgentNoteRead {
    try {
      const card = this.liveCard(id)
      const listed = this.assets.list(card.id)
      const contents = [...new Set(paths)].map((path) => {
        const file = this.assets.read(card.id, path)
        return {
          path,
          content: file.content,
          ...(file.truncated ? { truncated: true as const } : {})
        }
      })
      const live = this.deps.store.cards().filter((other) => other.status === 'active')
      return {
        ...summary(card),
        body: card.body,
        files: listed.files,
        ...(listed.truncated ? { filesTruncated: true as const } : {}),
        ...(contents.length ? { contents } : {}),
        ...noteLinks(card, live)
      }
    } catch (error) {
      throw withoutPaths(error)
    }
  }
  /**
   * Moves notes' files to the Trash and takes the notes off every board.
   *
   * One scan reads the folder. Then every note is checked, and a refusal (gone, only in
   * iCloud, or its file no longer the one scanned) moves nothing. Then the notes go one
   * at a time, the first one too: each file is checked again just before it moves, moved
   * to the Trash, and only then marked deleted in the index. The first note that cannot
   * go stops the rest, and the result says which went. A moved file stays in the Trash,
   * where Finder can put it back.
   *
   * The whole delete works in the folder it started in: moving the notes folder waits for
   * it (`whenIdle`), and `relocate` refuses while it runs.
   */
  /**
   * Renames a tag on every note that has it, or takes it off them when `to` is null.
   * Renaming to a tag that already exists merges the two. A note's edit time stays,
   * since its content did not change; returns how many notes changed.
   */
  retag(input: CardRetagInput): CardRetagResult {
    const changed = this.activeCards().filter((card) => card.tags.includes(input.from))
    if (input.to === input.from) return { changed: 0 }
    try {
      for (const card of changed) {
        const rest = card.tags.filter((tag) => tag !== input.from)
        const tags = input.to === null ? rest : [...new Set([...rest, input.to])]
        this.deps.store.putCard({ ...card, tags: tags.sort((a, b) => a.localeCompare(b)) })
      }
    } catch (error) {
      throw withoutPaths(error)
    } finally {
      if (changed.length) this.deps.changed()
    }
    return { changed: changed.length }
  }
  private activeCards(): Card[] {
    return this.deps.store.cards().filter((card) => card.status === 'active')
  }
  async remove(ids: string[]): Promise<CardRemoveResult> {
    if (this.removal) throw new OwltoError('busy', 'Notes are already being deleted.')
    let finish = () => {}
    this.removal = new Promise<void>((resolve) => {
      finish = resolve
    })
    const store = this.deps.store
    const root = store.folder
    let changed = false
    const trashed: string[] = []
    try {
      changed = store.scan()
      const placeholders = store.placeholderSet()
      const targets: DeleteTarget[] = []
      const refused = new Map<CardRemoveRefusal, string[]>()
      for (const id of ids) {
        const target = store.deleteTarget(id, placeholders)
        const reason = typeof target === 'string' ? target : store.checkTarget(target)
        if (reason) refused.set(reason, [...(refused.get(reason) ?? []), id])
        else if (typeof target !== 'string') targets.push(target)
      }
      for (const reason of REFUSAL_ORDER) {
        const cardIds = refused.get(reason)
        if (cardIds) {
          const stopped = new Set(cardIds)
          return {
            trashed,
            stopped: { reason, cardIds },
            untried: ids.filter((id) => !stopped.has(id))
          }
        }
      }
      for (const [index, target] of targets.entries()) {
        const untried = targets.slice(index + 1).map((t) => t.id)
        let reason: CardRemoveRefusal | null
        try {
          // Checked again right before the move: the file may have changed since the check above.
          reason = store.folder === root ? store.checkTarget(target) : 'changed'
          if (!reason) await this.deps.trash(target.path)
        } catch (error) {
          const code = errnoCode(error)
          return { trashed, stopped: { reason: 'failed', cardIds: [target.id], code }, untried }
        }
        if (reason) return { trashed, stopped: { reason, cardIds: [target.id] }, untried }
        trashed.push(target.id)
        changed = true
        // The note's files go with it; a folder that cannot move stays as an orphan.
        await this.assets.trash(target.id, this.deps.trash).catch((error: unknown) => {
          console.warn("[notes] could not trash a note's files:", errnoCode(error) ?? 'trash')
        })
        try {
          if (store.folder !== root) throw new Error('The notes folder moved.')
          store.markDeleted(target.id, this.boardsWithout(target.id))
        } catch (error) {
          // The file is in the Trash, and the next scan tombstones the note, but any board
          // places it had stay: say so, and stop before moving more.
          console.warn('[notes] could not record a deleted note:', errnoCode(error) ?? 'index')
          return { trashed, stopped: { reason: 'unrecorded', cardIds: [target.id] }, untried }
        }
      }
      return { trashed, stopped: null, untried: [] }
    } catch (error) {
      throw withoutPaths(error)
    } finally {
      this.removal = null
      finish()
      // The scan may have read changes made elsewhere, such as a note deleted in Finder.
      if (changed) this.deps.changed()
    }
  }
  /** The running delete, settled when it ends; null when none runs. */
  private removal: Promise<void> | null = null
  /** Resolves once no delete runs, so the notes folder can move without one in flight. */
  async whenIdle(): Promise<void> {
    while (this.removal) await this.removal
  }
  private boardsWithout(id: string) {
    const now = this.now()
    return this.deps.store
      .boards()
      .filter((board) => board.placements.some((p) => p.cardId === id))
      .map((board) => ({
        ...board,
        placements: board.placements.filter((p) => p.cardId !== id),
        updatedAt: now
      }))
  }
  saveBoard(input: BoardSaveInput): Board {
    const now = this.now()
    let board: Board
    if (input.action === 'add') {
      board = this.deps.store.putBoard({
        id: newId('bd'),
        name: input.name,
        projectId: this.projectId(input.projectId),
        status: 'active',
        placements: [],
        createdAt: now,
        updatedAt: now
      })
    } else if (input.action === 'rename') {
      board = this.deps.store.putBoard({
        ...this.liveBoard(input.id),
        name: input.name,
        projectId: this.projectId(input.projectId),
        updatedAt: now
      })
    } else {
      const live = new Set(this.deps.store.cards().map((card) => card.id))
      const current = this.liveBoard(input.id)
      // One place per card: a later entry wins, and cards deleted meanwhile drop out.
      // The renderer only sees live notes, so places of notes that are gone for now
      // (a synced file not downloaded yet) are kept as they were.
      const placed = new Map([
        ...current.placements.filter((p) => !live.has(p.cardId)).map((p) => [p.cardId, p] as const),
        ...input.placements.filter((p) => live.has(p.cardId)).map((p) => [p.cardId, p] as const)
      ])
      board = this.deps.store.putBoard({
        ...current,
        placements: [...placed.values()],
        updatedAt: now
      })
    }
    this.deps.changed()
    return board
  }
  removeBoard(id: string): void {
    const board = this.liveBoard(id)
    this.deps.store.putBoard({ ...board, placements: [], status: 'deleted', updatedAt: this.now() })
    this.deps.changed()
  }
  /**
   * Freezes the cards a message carries, in the order given. Refuses a card that
   * is gone, or cards whose text together would crowd out the model's context.
   */
  attach(ids: string[]): AttachedCard[] {
    const cards = [...new Set(ids)].map((id) => {
      const card = this.liveCard(id)
      return { id: card.id, rev: card.rev, title: card.title, body: card.body }
    })
    const size = cards.reduce((sum, card) => sum + card.title.length + card.body.length, 0)
    if (size > ATTACHED_TEXT_LIMIT)
      throw new OwltoError('invalid_request', 'These notes are too long to send together.')
    return cards
  }
  private liveCard(id: string): Card {
    const card = this.deps.store.card(id)
    if (card?.status !== 'active') throw missingCard()
    return card
  }
  private liveBoard(id: string): Board {
    const board = this.deps.store.board(id)
    if (board?.status !== 'active') throw missingBoard()
    return board
  }
  private projectId(id: string | null): string | null {
    if (id && !this.deps.projects().some((project) => project.id === id))
      throw new OwltoError('project_required', 'This project no longer exists.')
    return id
  }
}
