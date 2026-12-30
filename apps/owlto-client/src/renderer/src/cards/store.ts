import type { Failure, Reply } from '@owlto/sdk/shared/app'
import type {
  Board,
  BoardPlacement,
  BoardSave,
  Card,
  CardCapture,
  CardRef,
  CardSave
} from '@owlto/sdk/shared/cards'
import { create } from 'zustand'
import { UIError, uiFailure } from '../app/failures'
import {
  askDeleting,
  type Deleting,
  pruneDeleting,
  runDeleting,
  settleDeleting
} from './delete-state'

function unwrap<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new UIError(reply.error)
  return reply.value
}

/** The editor's id for a card that is not saved yet. */
export const NEW_CARD = 'new'

/** Which cards the library shows: cards are organized by their tags, not their project. */
export type CardFilter = { tag: string | null; query: string }
/** What the capture dialog is saving, and how it fills in the form. */
export type Capturing = {
  source: CardCapture['source']
  title: string
  preview: string
  projectId: string | null
}

type State = {
  status: 'idle' | 'loading' | 'ready' | 'failed'
  cards: Card[]
  boards: Board[]
  filter: CardFilter
  /** The board on screen; null shows the card list. */
  boardId: string | null
  /** The card open in the editor panel. */
  openCardId: string | null
  /** Notes left by following links, oldest first; Back returns to the last one. */
  trail: string[]
  /** Bumps each time a card is opened, so the editor starts fresh; adopting a new card's id keeps it. */
  editorSession: number
  /**
   * How the open note last changed: opened from elsewhere, reached by a link or Back inside
   * the note, or a new note that got its id. The right sidebar's tabs follow it.
   */
  navigation: 'open' | 'follow' | 'adopt'
  /** Cards picked to send, in the order they were picked. */
  selected: string[]
  capturing: Capturing | null
  /** The delete the dialog is asking about; null when it is closed. */
  deleting: Deleting | null
  /** True while the send dialog for `selected` is open. */
  choosingTarget: boolean
  /** Cards the next draft should start with, set when cards are sent to a thread. */
  pendingCards: CardRef[]
  error: Failure | null
  load(): Promise<void>
  setFilter(filter: Partial<CardFilter>): void
  showBoard(boardId: string | null): void
  openCard(cardId: string | null): void
  /** Opens a linked note, keeping the open one to come back to. */
  followLink(cardId: string): void
  /** Back from a followed link to the note before it; with none, closes the editor. */
  back(): void
  /** Points the open editor at the card it just created, without reopening it. */
  adoptCard(cardId: string): void
  toggleSelected(cardId: string): void
  setSelected(cardIds: string[]): void
  save(input: CardSave): Promise<Card | null>
  /**
   * Renames a tag on every note, merging it when `to` already exists, or removes it with null.
   * A filter on the old tag follows it. Returns how many notes changed, or null on failure.
   */
  retag(from: string, to: string | null): Promise<number | null>
  /** Opens the delete dialog for these notes. */
  askDelete(cardIds: string[]): void
  /** Closes the delete dialog, unless its delete is running. */
  cancelDelete(): void
  /** Moves the notes the dialog shows to the Trash, in order; true once every one went. */
  remove(): Promise<boolean>
  /** Shows the card's Markdown file in Finder. */
  reveal(cardId: string): Promise<void>
  startCapture(capturing: Capturing): void
  cancelCapture(): void
  capture(input: Omit<CardCapture, 'source'>): Promise<Card | null>
  saveBoard(input: BoardSave): Promise<Board | null>
  removeBoard(boardId: string): Promise<boolean>
  /** Moves cards on a board; the screen moves first and the save follows. */
  place(boardId: string, placements: BoardPlacement[]): Promise<void>
  chooseTarget(open: boolean): void
  /** Hands the picked cards to the next draft and clears the picks. */
  takeSelected(): CardRef[]
  setPending(cards: CardRef[]): void
  clearError(): void
}

/** Newer loads win, so a slow reply cannot overwrite what a later change brought. */
let generation = 0

export const useCardsStore = create<State>((set, get) => {
  async function action<T>(fn: () => Promise<Reply<T>>): Promise<T | null> {
    try {
      set({ error: null })
      return unwrap(await fn())
    } catch (error) {
      set({ error: uiFailure(error) })
      return null
    }
  }
  return {
    status: 'idle',
    cards: [],
    boards: [],
    filter: { tag: null, query: '' },
    boardId: null,
    openCardId: null,
    trail: [],
    editorSession: 0,
    navigation: 'open',
    selected: [],
    capturing: null,
    deleting: null,
    choosingTarget: false,
    pendingCards: [],
    error: null,
    load: async () => {
      const mine = ++generation
      if (get().status === 'idle') set({ status: 'loading' })
      const reply = await window.owlto.cards.library()
      if (mine !== generation) return
      if (!reply.ok) {
        set({ status: 'failed', error: reply.error })
        return
      }
      const { cards, boards } = reply.value
      const live = new Set(cards.map((card) => card.id))
      set((state) => ({
        status: 'ready',
        cards,
        boards,
        selected: state.selected.filter((id) => live.has(id)),
        // A new card has no id yet; it closes only when the user closes it.
        openCardId:
          state.openCardId && (state.openCardId === NEW_CARD || live.has(state.openCardId))
            ? state.openCardId
            : null,
        trail: state.trail.filter((id) => live.has(id)),
        deleting: pruneDeleting(state.deleting, live),
        boardId:
          state.boardId && boards.some((board) => board.id === state.boardId) ? state.boardId : null
      }))
    },
    setFilter: (filter) => set((state) => ({ filter: { ...state.filter, ...filter } })),
    showBoard: (boardId) => set({ boardId }),
    openCard: (openCardId) =>
      set((state) => ({
        openCardId,
        trail: [],
        editorSession: state.editorSession + 1,
        navigation: 'open'
      })),
    followLink: (cardId) =>
      set((state) => {
        if (state.openCardId === cardId) return {}
        const from = state.openCardId && state.openCardId !== NEW_CARD ? state.openCardId : null
        return {
          openCardId: cardId,
          trail: from ? [...state.trail, from] : [],
          editorSession: state.editorSession + 1,
          navigation: 'follow'
        }
      }),
    back: () =>
      set((state) => ({
        openCardId: state.trail.at(-1) ?? null,
        trail: state.trail.slice(0, -1),
        editorSession: state.editorSession + 1,
        navigation: 'follow'
      })),
    adoptCard: (openCardId) => set({ openCardId, navigation: 'adopt' }),
    toggleSelected: (cardId) =>
      set((state) => ({
        selected: state.selected.includes(cardId)
          ? state.selected.filter((id) => id !== cardId)
          : [...state.selected, cardId]
      })),
    setSelected: (selected) => set({ selected }),
    save: async (input) => {
      const card = await action(() => window.owlto.cards.save(input))
      if (card) await get().load()
      return card
    },
    retag: async (from, to) => {
      const result = await action(() => window.owlto.cards.retag({ from, to }))
      if (!result) return null
      set((state) => (state.filter.tag === from ? { filter: { ...state.filter, tag: to } } : {}))
      await get().load()
      return result.changed
    },
    askDelete: (cardIds) => {
      if (get().deleting?.pending) return
      set({ deleting: askDeleting(cardIds), error: null })
    },
    cancelDelete: () => {
      if (get().deleting?.pending) return
      set({ deleting: null, error: null })
    },
    remove: async () => {
      const request = get().deleting
      if (!request || request.pending) return false
      // The array identifies this request; a reply only settles the delete it started.
      const cardIds = request.cardIds
      set({ deleting: runDeleting(request) })
      const result = await action(() => window.owlto.cards.remove(cardIds))
      const mine = (state: State) => state.deleting?.cardIds === cardIds
      if (!result) {
        // Main failed before moving any file: the same set can be tried again.
        set((state) => (mine(state) ? { deleting: askDeleting(cardIds) } : {}))
        await get().load()
        return false
      }
      const gone = new Set(result.trashed)
      set((state) => ({
        // Every note went: the dialog closes. Otherwise it keeps what is left to try, or,
        // with nothing left, shows how the delete ended until the user closes it.
        deleting: mine(state) ? settleDeleting(cardIds, result) : state.deleting,
        cards: state.cards.filter((card) => !gone.has(card.id)),
        selected: state.selected.filter((id) => !gone.has(id)),
        openCardId: state.openCardId && gone.has(state.openCardId) ? null : state.openCardId,
        trail: state.trail.filter((id) => !gone.has(id))
      }))
      await get().load()
      return result.stopped === null
    },
    reveal: async (cardId) => {
      await action(() => window.owlto.cards.reveal(cardId))
    },
    startCapture: (capturing) => set({ capturing, error: null }),
    cancelCapture: () => set({ capturing: null }),
    capture: async (input) => {
      const capturing = get().capturing
      if (!capturing) return null
      const card = await action(() =>
        window.owlto.cards.capture({ ...input, source: capturing.source })
      )
      if (card) {
        set({ capturing: null })
        await get().load()
      }
      return card
    },
    saveBoard: async (input) => {
      const board = await action(() => window.owlto.cards.saveBoard(input))
      if (board) await get().load()
      return board
    },
    removeBoard: async (boardId) => {
      const done = (await action(() => window.owlto.cards.removeBoard(boardId))) !== null
      if (done) await get().load()
      return done
    },
    place: async (boardId, placements) => {
      set((state) => ({
        boards: state.boards.map((board) =>
          board.id === boardId ? { ...board, placements } : board
        )
      }))
      const saved = await action(() =>
        window.owlto.cards.saveBoard({ action: 'place', id: boardId, placements })
      )
      if (!saved) await get().load()
    },
    chooseTarget: (choosingTarget) => set({ choosingTarget }),
    takeSelected: () => {
      const { selected, cards } = get()
      const refs = selected.flatMap((id) => {
        const card = cards.find((c) => c.id === id)
        return card ? [{ id: card.id, title: card.title }] : []
      })
      set({ selected: [], choosingTarget: false })
      return refs
    },
    setPending: (pendingCards) => set({ pendingCards }),
    clearError: () => set({ error: null })
  }
})

/** Keeps the library current while the app runs. Returns the cleanup. */
export function watchCards(): () => void {
  void useCardsStore.getState().load()
  return window.owlto.cards.onChanged(() => void useCardsStore.getState().load())
}
