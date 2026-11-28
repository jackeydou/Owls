# Task Previews

A Router worker can hand the user something to look at, such as an HTML mockup,
a design option, or an image, as a **preview artifact**. Owlto renders an HTML
preview inside the app, isolated from the app and the network, with a switch
to the file's source. Previews live in a task artifacts folder, never in a
project, so they never mix with the project's own HTML files.

## Folder

- Each worker gets `<dataRoot>/task-artifacts/<workerId>/`
  (`taskArtifactsHome()` in `src/main/owlto-paths.ts`; the data root follows
  the usual bootstrap and `--owlto-data-root` flow, never an environment
  variable). It is created before each of the worker's turns
  (`WorkerPool.prepare`).
- Owlto trusts only `TaskArtifacts.trustedFolder()`: the root's resolved path
  plus the worker ID, and only while that entry is a real directory, not a
  symlink. A worker folder replaced by a symlink gets no instructions, no
  writable grant, no accepted previews, and serves nothing. Nothing a report
  says about a folder is taken as a trust root.
- The worker's instructions name the folder (`previewInstructions` in
  `src/main/router/prompt.ts`) and ask for one subfolder per preview.
- The agent may write there without asking: Codex gets it as a sandbox
  writable root, Claude Code as an additional directory, and Cursor and
  Antigravity accept edits inside it (`TurnProfile.writable`). For Cursor and
  Antigravity, an edit is accepted only when its target, or the nearest parent
  that exists for a file still to be made, resolves through symlinks to inside
  the folder's own resolved path; a path with `..` always asks
  (`realPathInside` in `src/main/acp/normalize.ts`).

## Report Contract

```json
{ "kind": "preview", "ref": "/abs/path/index.html", "title": "Option A", "format": "html" }
```

- `format` is `html` (`.html`, `.htm`) or `image` (`.png`, `.jpg`, `.jpeg`,
  `.gif`, `.webp`, `.avif`, `.svg`). `title` is 1–120 characters in the user's
  language. The entry file can be at most 32 MB for `html` (what the protocol
  serves) and 16 MB for `image` (what the viewer inlines)
  (`PREVIEW_ENTRY_BYTES`); the report tool refuses a larger one with the
  limit in its error. `file`, `url`, and `note` artifacts are unchanged, and stored
  reports without previews read as before.
- Owlto checks each preview against the worker's own folder, after following
  symlinks: the file must exist, be a regular file inside the folder, and have
  an extension of its format (`TaskArtifacts.check`). A relative `ref` is taken
  under the folder. The stored `ref` is the file's real path.
- Through the report tool, a bad preview is refused with an error the agent
  can fix. A final-message report cannot be sent back, so a bad preview there
  is kept as a plain `file` artifact.
- Final and progress reports both take previews. A progress report's
  previews are on its `worker_progress` event, in the batch, and in `recall`.
- Every accepted preview is added to the worker's `previews` list (one entry
  per file, newest last, at most 100), stored with the worker record. The
  viewer looks previews up there, so a follow-up report that replaces
  `report` does not break the link to an earlier preview.
- The Router's batch shows `preview:"<title>" (<format>) <path>`. The Router
  is told to link the path; a link to a reported preview opens it rendered.

## Viewing

- The file viewer asks main for the file as usual. When the file's real path
  matches a preview a worker reported, and it is still a valid preview, the
  result carries `taskPreview` with an `owlto-preview://<workerId>/<path>` URL.
  A preview whose file has since grown past its limit carries
  `view.kind: 'too_large'`, and the viewer says so instead of rendering it.
  Any other file, including other HTML in the artifacts folder or a project,
  shows as source.
- The worker's Artifacts list shows a preview's title and format with an
  **Open preview** button. A Router link to the same path opens the same view.
- An HTML preview opens in Preview mode with a Preview / Source switch
  (`SegmentedControl`, a keyboard-operable radio group) in the viewer's path
  bar. Source mode is the existing code view. An image preview uses the
  existing image view; an SVG preview also gets the switch, with its source cut
  at 1 MB like any text file (`source` on the image body). Viewing another Mac through Remote Router shows the
  source, since the preview files are on the other Mac.

## Isolation

- `owlto-preview` is registered as a privileged `standard`, `secure`,
  `corsEnabled` scheme, and served by `protocol.handle` on the app's session
  (`TaskArtifacts.respond`). It answers only GET/HEAD for a worker the app
  knows, only for files inside that worker's trusted folder, only for known
  content types, and at most 32 MB per file. It opens the file first, then
  checks that the resolved path is inside the folder and is the same file
  (device and inode) as the one open, and reads from the open handle, so a
  symlink swapped in between cannot redirect the read. Everything else is
  a 404 that names nothing on disk.
- The iframe has `sandbox="allow-scripts"`: scripts run with an opaque origin,
  without popups, forms, top navigation, or access to the app page. The app's
  preload does not run in subframes, so there is no `window.owlto` and no
  Node.
- Every response carries a CSP: `'self'` for scripts, styles, images, fonts,
  and media (plus inline code and `data:`/`blob:` URLs), `connect-src`,
  `frame-src`, `worker-src`, `object-src`, and `form-action` `'none'`, and
  `sandbox allow-scripts`. `'self'` is the worker's own
  `owlto-preview://<workerId>` origin, so a preview cannot load another
  worker's files or anything from the network. A host source naming that URL
  does not work: Chromium in Electron 45 matches no host source on a custom
  scheme.
- The main window's `will-frame-navigate` handler keeps a preview frame on its
  own worker's files: only the app page may point a frame at a preview, and a
  preview can navigate only within its own worker host
  (`previewNavigationAllowed`).
- `tests/admin/task-preview-frame.cjs` (run by `pnpm test:desktop`) checks
  all of this in a real Electron window.

## Lifecycle

- Previews are independent of the worker's git worktree: releasing or
  discarding the worktree leaves them.
- They open while the worker record exists, including after the worker is
  removed from the thread or sends later reports, and the folder stays on disk.
- Deleting the thread deletes its workers' artifacts folders.
- A preview whose file was deleted or moved out of the folder no longer
  renders; the viewer shows the usual missing or source state.
