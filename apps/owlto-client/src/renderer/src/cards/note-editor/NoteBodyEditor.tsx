import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { resolveNoteLink } from '../note-links'
import { useCardsStore } from '../store'
import { noteDirectiveNote, noteDirectivePreview } from './directive-widget'
import { toggleInlineMark } from './format-commands'
import { markdownLivePreview } from './live-preview'
import { mathPreview } from './math-widget'
import { mermaidPreview } from './mermaid-widget'
import { NoteLinkPicker, type OpenPicker } from './NoteLinkPicker'
import {
  insertNoteLink,
  linkQuery,
  noteLinks,
  notesChanged,
  type PickerKeys
} from './note-link-widget'
import './note-editor.css'

const samePicker = (a: OpenPicker | null, b: OpenPicker | null) =>
  a === b ||
  (a !== null && b !== null && a.query === b.query && a.x === b.x && a.y === b.y && a.top === b.top)

export type NoteBodyEditorHandle = { focus: () => void }

type Props = {
  value: string
  maxLength: number
  label: string
  placeholder: string
  onChange: (value: string) => void
  /** The note being edited, null until a new note is first saved; directives load its files. */
  noteId: string | null
  ref?: Ref<NoteBodyEditorHandle>
}

/**
 * A note's body, edited in place as live Markdown: what you see is styled, and what is saved
 * is exactly the text you typed. The value seeds the editor once; later edits flow out
 * through onChange.
 */
export function NoteBodyEditor({
  value,
  maxLength,
  label,
  placeholder: hint,
  onChange,
  noteId,
  ref
}: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const changed = useRef(onChange)
  changed.current = onChange
  const seed = useRef({ value, maxLength, label, hint, noteId })
  const noteSlot = useRef(new Compartment())
  const [picker, setPicker] = useState<OpenPicker | null>(null)
  const pickerKeys = useRef<PickerKeys>(() => false)

  useImperativeHandle(ref, () => ({
    focus: () => {
      const current = view.current
      if (!current) return
      current.focus()
      current.dispatch({ selection: { anchor: 0 }, scrollIntoView: true })
    }
  }))

  useEffect(() => {
    const parent = host.current
    if (!parent) return
    const initial = seed.current
    const editor = new EditorView({
      parent,
      state: EditorState.create({
        doc: initial.value,
        extensions: [
          history(),
          markdown({ base: markdownLanguage }),
          markdownLivePreview,
          noteSlot.current.of(noteDirectiveNote.of(initial.noteId)),
          noteDirectivePreview,
          mathPreview,
          mermaidPreview,
          noteLinks(
            () => (target) => resolveNoteLink(useCardsStore.getState().cards, target) !== null,
            () => pickerKeys.current
          ),
          EditorView.lineWrapping,
          placeholder(initial.hint),
          EditorView.contentAttributes.of({ 'aria-label': initial.label, spellcheck: 'false' }),
          EditorState.transactionFilter.of((tr) =>
            tr.docChanged && tr.newDoc.length > initial.maxLength ? [] : tr
          ),
          keymap.of([
            { key: 'Mod-b', run: toggleInlineMark('**') },
            { key: 'Mod-i', run: toggleInlineMark('*') },
            { key: 'Mod-e', run: toggleInlineMark('`') },
            ...markdownKeymap,
            ...historyKeymap,
            indentWithTab,
            ...defaultKeymap
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) changed.current(update.state.doc.toString())
            const query = update.view.hasFocus ? linkQuery(update.state) : null
            const at = query ? update.view.coordsAtPos(query.from) : null
            const next =
              query && at ? { query: query.query, x: at.left, y: at.bottom, top: at.top } : null
            setPicker((prev) => (samePicker(prev, next) ? prev : next))
          })
        ]
      })
    })
    view.current = editor
    // A note added, renamed, or deleted elsewhere changes which links reach a note.
    const offCards = useCardsStore.subscribe((state, prev) => {
      if (state.cards !== prev.cards) editor.dispatch({ effects: notesChanged.of(null) })
    })
    return () => {
      offCards()
      editor.destroy()
      view.current = null
    }
  }, [])

  useEffect(() => {
    view.current?.dispatch({
      effects: noteSlot.current.reconfigure(noteDirectiveNote.of(noteId))
    })
  }, [noteId])

  return (
    <>
      <div ref={host} className="note-body-editor" />
      {picker ? (
        <NoteLinkPicker
          picker={picker}
          exclude={noteId}
          keys={pickerKeys}
          onPick={(note) => {
            if (view.current) insertNoteLink(view.current, note)
          }}
        />
      ) : null}
    </>
  )
}
