import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { type Ref, useEffect, useImperativeHandle, useRef } from 'react'
import { noteDirectiveNote, noteDirectivePreview } from './directive-widget'
import { toggleInlineMark } from './format-commands'
import { markdownLivePreview } from './live-preview'
import { mathPreview } from './math-widget'
import { mermaidPreview } from './mermaid-widget'
import './note-editor.css'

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
          })
        ]
      })
    })
    view.current = editor
    return () => {
      editor.destroy()
      view.current = null
    }
  }, [])

  useEffect(() => {
    view.current?.dispatch({
      effects: noteSlot.current.reconfigure(noteDirectiveNote.of(noteId))
    })
  }, [noteId])

  return <div ref={host} className="note-body-editor" />
}
