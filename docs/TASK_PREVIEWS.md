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
- Trust is anchored on the data root. `TaskArtifacts.trustedRoot()` is the
  data root's resolved path plus the plain folder name `task-artifacts`, and
  counts only while that entry is a real directory, not a symlink.
  `trustedFolder()` is that root plus the worker ID, likewise a real
  directory. A root or worker folder redirected by a symlink gets no
  instructions, no writable grant, no accepted previews, no viewer access, no
  protocol responses, and thread deletion removes nothing through it. Nothing
  a report says about a folder is taken as a trust root.
- The worker's instructions name the folder (`previewInstructions` in
  `packages/owlto-sdk/src/core/router/prompt.ts`) and ask for one subfolder per preview.
  They also ask the worker to save long write-ups (a detailed report, review,
  or plan) there as Markdown files reported as file artifacts, so the report
  summary itself stays short.
- The agent may write there without asking: Codex gets it as a sandbox
  writable root, Claude Code as an additional directory, and Cursor and
  Antigravity accept edits inside it (`TurnProfile.writable`). For Cursor and
  Antigravity, an edit is accepted only when its target, or the nearest parent
  that exists for a file still to be made, resolves through symlinks to inside
  the folder's own resolved path. Only entries that do not exist at all are
  skipped toward a parent; an entry that exists but cannot be resolved (a
  dangling or looping symlink, no permission) asks, and a path with `..`
  always asks (`realPathInside` in `packages/owlto-sdk/src/core/acp/normalize.ts`).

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
  artifacts are on its `worker_progress` event, in the batch, and in `recall`.
  An unread progress note is normally dropped when a newer note arrives or the
  turn ends; a note that carries artifacts is never dropped, so the Router
  reads its previews whether the final report is full, empty, or the turn
  fails or stops.
- Every accepted preview is merged into the worker's `previews` list, stored
  with the worker record (`mergePreviews` in `packages/owlto-sdk/src/core/router/workers.ts`):
  one entry per file, a later entry for the same file (in the same report or
  a later one) replaces the earlier one and moves to the end, at most 100. A
  worker saved before the list existed starts from its last report's
  previews; the list is written before `report` is replaced, even by a final
  report with no previews. The viewer looks previews up in the same list, so a follow-up
  report that replaces `report` does not break the link to an earlier
  preview.
- The Router's batch shows `preview:"<title>" (<format>) <path>`. The Router
  is told to link the path; a link to a reported preview opens it rendered.

## Viewing

- Every read of a file a message or worker points at goes through one module,
  `packages/owlto-sdk/src/core/app/contained-file.ts`, against a trust anchor: a root path that
  is already resolved and checked, used as given and never resolved again (the
  host passes the artifacts root to the viewer as `resolved: true`, so the
  root being swapped for a symlink after the check cannot move the boundary).
  - `openContained` opens the file first, non-blocking, so a FIFO or device
    cannot hang Owlto; requires a regular file; requires its resolved path
    inside the anchor; and requires that path to be the very file that is open
    (device and inode). Its failures are typed: `not_file` (shown as "can't
    be previewed"), `outside`, and `unreadable` (the OS refused, such as for
    permissions), which the viewer shows as its own message, not as an empty
    file.
  - `readOpened` reads from the handle, looping over short reads up to the
    requested bound or the end of the file, and says whether the whole file
    was read; the viewer marks text truncated from that, and the protocol
    serves only whole files.
  - Root policy: the task artifacts location (`TaskArtifacts.location()`, the
    data root's resolved path plus `task-artifacts`) is reserved whether or not
    its root is trusted right now. The host leaves out every user root
    (project, workspace, worker folder) at or under that location, by any
    alias. `atOrUnder` in `contained-file.ts` resolves a path the way the OS
    does, one entry at a time, reading each symlink's target, and checks every
    entry it passes through: by its resolved parent plus name, or as the same
    directory entry (device and inode, so another letter case counts). An
    alias pointing straight at the root or a worker folder, an alias of a
    folder above it, and a path through it all count, whether the root is
    trusted, redirected, or missing; a loop or an entry that cannot be
    checked counts too (fail closed). Paths there are
    readable only through the trusted root, passed as a resolved anchor; when
    the root is missing or redirected there is no anchor, so they are
    `outside` rather than read through an overlapping project. User roots
    above the location (say, the data root as a project) stay; the deepest
    remaining root labels a file, and whether a path is in the location is
    decided against the location and every anchor, not only the labeling
    root. "Open in" uses the same scope.
  - No folder inside a resolved anchor is listed: the artifacts root is
    worker-writable, and Node cannot list a folder from an open handle (on
    macOS `opendir('/dev/fd/N')` fails with `ENOTDIR`), so a listing could not
    be bound to the folder that was checked. The viewer returns `unlisted`
    and the folder's files still open one by one. Folders in the user's own
    roots list by path (`listContained`): it checks that the folder resolves
    inside the root, and after listing that it still resolves to the same
    path and is the same directory (device and inode), so a folder renamed or
    replaced by then gives no listing instead of a stale one. That catches
    visible changes only; it is not a binding, which is why anchors do not
    list at all. Opening any listed name goes through `openContained`.
  - A relative link is tried under each base in order and the first base
    that has the file wins; a base where a folder has no search permission is
    remembered and reported as `unreadable` only if no later base has the
    file. An absolute path behind such a folder is `unreadable` inside a root
    and `outside` elsewhere. An image whose read ends early (the file shrank)
    is `unreadable` rather than an empty image.
  The viewer's source and image views and the preview protocol all read
  this way, and the viewer looks a preview up by the opened file's
  resolved path before reading it.
- The file viewer asks main for the file as usual. When the file's real path
  matches a preview a worker reported, and it is still a valid preview, the
  result carries `taskPreview` with an `owlto-preview://<workerId>/<path>` URL.
  A preview whose file has since grown past its limit carries
  `view.kind: 'too_large'`, and the viewer says so instead of rendering it.
  An `.html`/`.htm` file in a known worker's own artifacts folder that the
  worker did not report as a preview (reported as a plain `file`, or only
  linked) renders the same way, titled by its file name, under the same checks
  and limits. Any other file, including HTML in a project, shows as source.
- The worker's Artifacts list shows a preview's title and format. Resting the
  pointer on the title (or focusing it from the keyboard) shows the preview in
  a small card at the pointer: the image, or the HTML page laid out 1280 px
  wide and scaled down in the same sandboxed frame. A click shows it large: an
  image in the image viewer, a page in a modal with a button to the file
  viewer (where its source is). What the device cannot render, such as another
  Mac's HTML page, opens in the file viewer. A Router link to the same path
  opens the file viewer.
- An HTML preview opens in Preview mode with a Preview / Source switch
  (`SegmentedControl`, a keyboard-operable radio group) in the viewer's path
  bar. Source mode is the existing code view. An image preview uses the
  existing image view; an SVG preview also gets the switch, with its source cut
  at 1 MB like any text file (`source` on the image body). Viewing another Mac through Remote Router shows the
  source, since the preview files are on the other Mac.

## Isolation

The serving, policy, and navigation helpers are shared with note pages
(`packages/owlto-sdk/src/core/app/sandboxed-files.ts`, see `docs/NOTE_DIRECTIVES.md`).

- `owlto-preview` is registered as a privileged `standard`, `secure`,
  `corsEnabled` scheme, and served by `protocol.handle` on the app's session
  (`TaskArtifacts.respond`). It answers only GET/HEAD for a worker the app
  knows, only for files inside that worker's trusted folder (read through
  `openContained`), only for known content types, and within the same
  limits as the report tool and viewer: 16 MB for images, 32 MB for anything
  else. Everything else is a 404 that names nothing on disk.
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
