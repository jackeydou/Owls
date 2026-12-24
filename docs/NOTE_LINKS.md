# Note links

Notes link to each other with plain Markdown whose URL names the target note by id:

```md
See the [packing list](owlto://note/c_0123456789ab).
```

The id is the `id` in the target note's frontmatter. A note's file is renamed when its
title changes, so links by title or file name would break; an id link keeps working, and in
other editors and on GitHub it reads as an ordinary link. Owlto never rewrites other notes
when a title changes: the link text stays as written.

`[[Title]]` and `[[Title|shown text]]`, as Obsidian writes them, are read too, by title (case
and spacing ignored; with several notes of one title, the one changed last). Owlto itself
only writes id links. Links inside code spans and fences are examples, not links.

The shared helpers live in `packages/owlto-sdk/src/shared/note-links.ts`.

## Where links work

- **Note editor (Mac):** typing `[[` opens a picker of notes, filtered by what follows; Enter
  or Tab inserts `[Title](owlto://note/<id>)`, Escape closes it. Cmd-click (Ctrl-click off
  macOS) opens the linked note in the right sidebar; Back returns to the note before it. A
  link to a note that no longer exists reads muted and struck through.
- **Messages and note tiles (Mac):** a click opens the note in the right sidebar. Streamdown's
  hardening blocks `owlto:` URLs, so `remark-file-links.ts` rewrites them to
  `#owlto-note:<id>` first, as it does for local files.
- **iOS:** tapping an id link in a message or a note opens it on the Notes tab (when the tab
  is on). `[[Title]]` is plain text there for now.
- **Agents:** the `save_note` / `edit_note` body fields describe the link syntax, the Router
  prompt asks it to link notes it names in replies, and `read_note` returns `links` (notes
  this one links to, by id and current title, or `missing`) and `linkedFrom` (notes that link
  here).

## Not built yet

- Registering `owlto://` with macOS, so a link clicked in another app opens Owlto.
- `[[Title]]` on iOS, and a backlinks list in the note editor.
