import { EditorSelection, type StateCommand } from '@codemirror/state'

/**
 * Wraps each selection in an inline mark such as `**`, or takes the mark off when the
 * selection already sits inside one. An empty selection gets an empty pair to type into.
 */
export const toggleInlineMark =
  (markText: string): StateCommand =>
  ({ state, dispatch }) => {
    const size = markText.length
    const change = state.changeByRange((range) => {
      const before = state.sliceDoc(range.from - size, range.from)
      const after = state.sliceDoc(range.to, range.to + size)
      if (before === markText && after === markText)
        return {
          changes: [
            { from: range.from - size, to: range.from },
            { from: range.to, to: range.to + size }
          ],
          range: EditorSelection.range(range.from - size, range.to - size)
        }
      return {
        changes: [
          { from: range.from, insert: markText },
          { from: range.to, insert: markText }
        ],
        range: EditorSelection.range(range.from + size, range.to + size)
      }
    })
    dispatch(state.update(change, { scrollIntoView: true, userEvent: 'input' }))
    return true
  }
