import type { JSONContent } from '@tiptap/core'
import { create } from 'zustand'
import type { AgentProvider } from '../../../shared/agents'
import type { Attachment } from '../../../shared/attachments'
import type { CardRef } from '../../../shared/cards'

/**
 * Unsent drafts, kept per place the user writes: each thread, the new-thread line,
 * and each worker panel. They live for the app session, so leaving a page and
 * coming back finds the draft as it was; a send clears it.
 */

/** The new thread's first line; it has no thread id until the first send. */
export const NEW_THREAD_DRAFT = 'thread:new'
export const threadDraftKey = (threadId: string | undefined): string =>
  threadId ? `thread:${threadId}` : NEW_THREAD_DRAFT
export const workerDraftKey = (workerId: string): string => `worker:${workerId}`

/**
 * What the editor held: its document, the worker it addressed or the agent it picked,
 * and the notes it carried.
 */
export type SavedDraft = {
  /** The editor's document; null when nothing is typed. */
  doc: JSONContent | null
  mentionId: string | null
  agent: AgentProvider | null
  cards: CardRef[]
}

/** A file in a draft. Main keeps a copy as soon as it is added, so sending only names it. */
export type DraftFile = {
  key: string
  name: string
  mimeType: string
  size: number
  /** An object URL for an image's thumbnail; revoked when the file leaves the draft. */
  preview: string | null
  /** A text file's first lines, read once it is added. */
  excerpt: string | null
  state: 'staging' | 'ready' | 'failed'
  attachment: Attachment | null
}

type DraftState = {
  texts: Record<string, SavedDraft>
  files: Record<string, DraftFile[]>
  /** Keeps the draft's text side; a blank draft is dropped rather than stored. */
  saveText(key: string, draft: SavedDraft): void
  updateFiles(key: string, change: (files: DraftFile[]) => DraftFile[]): void
  /** Forgets everything the draft held, as a send does. */
  clear(key: string): void
}

const NO_FILES: DraftFile[] = []

export const isBlankDraft = (draft: SavedDraft): boolean =>
  !draft.doc && !draft.mentionId && !draft.agent && !draft.cards.length

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record
  const { [key]: _, ...rest } = record
  return rest
}

export const useDraftStore = create<DraftState>((set) => ({
  texts: {},
  files: {},
  saveText: (key, draft) =>
    set((s) => ({
      texts: isBlankDraft(draft) ? without(s.texts, key) : { ...s.texts, [key]: draft }
    })),
  updateFiles: (key, change) =>
    set((s) => {
      const next = change(s.files[key] ?? NO_FILES)
      return { files: next.length ? { ...s.files, [key]: next } : without(s.files, key) }
    }),
  clear: (key) => set((s) => ({ texts: without(s.texts, key), files: without(s.files, key) }))
}))

export const savedDraft = (key: string | undefined): SavedDraft | undefined =>
  key ? useDraftStore.getState().texts[key] : undefined

export const draftFiles = (key: string): DraftFile[] =>
  useDraftStore.getState().files[key] ?? NO_FILES

export const useDraftFiles = (key: string): DraftFile[] =>
  useDraftStore((s) => s.files[key] ?? NO_FILES)
