# Note directives

A note can hold a block that Owlto draws instead of text. `::html` is an HTML page that runs
inside the note, kept in its own file so the note stays short. `::app` is a card for an Owlto
mini app that opens the app's window.

```markdown
Q3 pricing at a glance:

::html{src="pricing.html" height=360 title="Q3 pricing"}

::app{id="english-grammar"}
```

## Syntax

- One line on its own (a top-level paragraph of exactly that line): `::name{attrs}`.
  This is the leaf form of the generic directives proposal, as `remark-directive` reads
  it. A directive inside a list, a quote, or a code block, or sharing its paragraph with
  other text, stays text.
- Attributes: `key="value"`, `key='value'`, or `key=value`, separated by spaces. Anything
  else on the line leaves it as text.
- Known names: `app`, `html`. An unknown name stays text, so other tools' directives are
  untouched.
- The parser lives in `packages/owlto-sdk/src/shared/note-directives.ts`; the iOS app mirrors it in
  `MarkdownParser.swift` (`NoteDirective`), with the same cases in both test suites.

### `::html`

| Attribute | Meaning |
| --- | --- |
| `src` | The page, relative to the note's files folder: `pricing.html`, `charts/q3.html`. No `..`, leading `/`, scheme, or hidden segment. |
| `height` | The frame's height in CSS pixels until the page reports its own (80–2000, default 320). |
| `title` | The label above the frame; `src` otherwise. |

### `::app`

| Attribute | Meaning |
| --- | --- |
| `id` | The mini app: its folder name in the Apps folder, lowercase words joined by hyphens, at most 64 characters. |
| `title` | The name to show where the app is not found, such as on iOS; the app's own name otherwise. |

The card never runs the app inside the note or message. It shows the app's name and an Open
button that builds the app and opens its window, or its floating panel when the manifest
declares one, as the Mini apps list does. A missing app, a bad `id`, or the mini apps
experiment being off shows as a line on the card instead of the button. It needs no files
folder, so it is also the one directive messages draw (`MESSAGE_DIRECTIVE_NAMES`).

## Files

- Each note's files sit in `<notes folder>/assets/<noteId>/`, next to the Markdown files.
  The folder is keyed by the note's id (its frontmatter `id`), so renaming a note, which
  renames its file, keeps the link.
- Agents write them with the `files` argument of `save_note` and `edit_note`
  (`packages/owlto-sdk/src/core/cards/tools.ts`): up to 20 text files a call (`.html`, `.htm`, `.css`, `.js`,
  `.mjs`, `.json`, `.svg`, `.txt`), 1 M characters each, 4 M in all. A file of the same
  path is replaced. Bad paths or types are refused before the note is saved.
- Agents read them with `read_note`, which lists a note's files (sorted, up to 200, no
  symlinks or hidden entries) and returns the text of up to 10 named files of those same
  types, cut at 100 K characters each. `list_notes` finds notes by tag or words. Both run in
  the app process, so they work while the notes folder sits in iCloud Drive, which a
  worker's shell may not be allowed to open.
- Deleting a note moves its files folder to the Trash with it.
- Moving notes into or out of iCloud brings `assets/` along (`transferNotes`); a file iCloud
  has not downloaded holds back a copy out of iCloud, like a note does.
- The notes scan reads only Markdown files directly in the folder, on the Mac and on iOS,
  so nothing in `assets/` is taken for a note.

## Rendering

- Note editor (CodeMirror): `note-editor/directive-widget.tsx` replaces a directive line
  with its block while the caret is elsewhere, as tables do; the pencil button, or moving
  the caret onto the line, shows its Markdown.
- Board tiles (`CardBody`): `remarkNoteDirectives` turns the line into a code block of a
  private language that a Streamdown custom renderer draws, as a compact stand-in. An `::app`
  card there has no Open button, since clicking the tile opens the note.
- Messages (`ConversationItem`): `remarkMessageDirectives` draws only `::app` lines, as cards
  with an Open button. Other directive lines in a Router or worker reply stay text, since a
  message has no files folder.
- iOS: a note shows the page in a WKWebView (`Owlto/UI/NoteHTMLView.swift`), with a reload
  button; see "iOS" under Isolation. The phone reads the files from the same iCloud folder as
  the note (`Notes/assets/<noteId>/`), downloading a file iCloud holds only in the cloud before
  serving it, so pages show only once the Mac's notes sync through iCloud. Messages keep a
  stand-in card naming the page. An `::app` line shows as a card naming the app, saying it
  opens in Owlto on the Mac.

## Isolation

The page is untrusted: agents write it, and synced notes come from other devices. It
runs like a task preview (see `docs/TASK_PREVIEWS.md`), through the shared helpers in
`packages/owlto-sdk/src/core/app/sandboxed-files.ts`:

- `owlto-note-asset://<noteId>/<path>` is a privileged `standard`, `secure`, `corsEnabled`
  scheme served by `CardService.serveAsset`. It answers GET/HEAD only, for a live note,
  only files inside that note's folder (through `openContained`), by known content type,
  up to 32 MB. A symlinked `assets` or note folder counts as missing. Everything else is a
  404 that names nothing on disk.
- Each note is its own origin, so one note's page cannot load another note's files.
- The iframe has `sandbox="allow-scripts"`, and every response carries `noteAssetCsp()`
  (`sandboxedCsp({ network: true })`): the page's own files, inline code, `data:`/`blob:`
  URLs, and `https:` for scripts, styles, images, fonts, and media; `connect-src https:
  wss:` for `fetch` and WebSockets; `frame-src`, `worker-src`, `object-src`, `form-action`,
  and `base-uri` `'none'`. No plain http, no `window.owlto`, no Node. Task previews keep the
  offline policy.
- Note pages may reach the web, never this machine or the local network:
  `guardNoteNetwork` (`src/main/app/sandboxed-network.ts`) checks every web request a note
  frame makes on the app window's session and allows only https/wss to a public host.
  It refuses `localhost`, `*.localhost`, `*.local`, `*.internal`, single-label names, and
  any loopback, private, link-local, carrier-grade NAT, or multicast address, including
  names that resolve to one (such as `localtest.me`). Chromium resolves names again on its
  own, so DNS rebinding between the two lookups is not covered. The guard is the session's
  only `onBeforeRequest` listener; the in-app browser uses its own session.
- Known gaps the CSP cannot close: WebRTC (Chromium has no `webrtc-src`) and DNS
  prefetch.
- `will-frame-navigate` (`sandboxedNavigationAllowed`) keeps a page on its own note's files.
- HTML responses get a short script appended that posts the page's height to the app; the
  frame accepts the message only from its own `contentWindow` and keeps it in range.
- Files are served with `Cache-Control: no-store`; the reload button, or reopening the
  note, shows their latest text.

### iOS

The phone follows the same rules as far as WebKit lets it (`NoteAssets.swift`,
`NoteHTMLView.swift`):

- Each page gets its own `WKWebView` with a non-persistent data store and a
  `WKURLSchemeHandler` for `owlto-note-asset` bound to that one note: GET only, the same
  path rules and content types, up to 32 MB, files that resolve inside the note's folder
  while `assets` and the note's folder are real directories. Everything else is a 404.
- Every response carries the Mac's policy with two changes: the note's own files are also
  named by scheme (`owlto-note-asset:`), since WebKit may not match `'self'` on a custom
  scheme, and there is no `sandbox` directive, since the page is the whole web view with
  nothing of the app's to reach and an opaque origin would cost it its own files.
- A `WKContentRuleList` stands in for `guardNoteNetwork`: only the note's scheme, `data:`,
  `blob:`, and https/wss load, and https/wss to `localhost`, `*.localhost`, `*.local`,
  `*.internal`, single-label names, and loopback, private, link-local, CGNAT, benchmark,
  multicast, or local IPv6 literals are blocked. Rules match the URL only, so a public name
  that resolves to a private address is not caught there.
- The `RTCPeerConnection` family is removed before the page's scripts run, which closes the
  WebRTC gap the Mac still has.
- Navigation stays on the note's own files; a link the user taps to an https page opens in
  the browser. `window.open` gets nothing.
- The height comes back through a script message handler in a content world of its own,
  clamped to the same range.

## Not built yet

Planned, in no fixed order. Each one updates this doc when it lands.

### Network control

- **Allowlist in Settings.** A global list of hosts note pages may reach, starting with a
  few CDNs (cdnjs, jsdelivr, unpkg). Each page's CSP is built from it, so the browser
  enforces it and a page's own `<meta>` CSP can only narrow it. CSP has no blocklist form;
  extra blocks (trackers, more private ranges) go in `guardNoteNetwork`.
- **Per-note grants.** Hosts beyond the global list are granted by the user on the Mac,
  stored on this device and never in the note, so a synced note cannot grant itself access.
  A directive may name the hosts it needs (for example `network="api.example.com"`), but
  only as a request the user approves.
- **Request log.** Show which hosts a note page asked for, from `guardNoteNetwork`.
- **WebRTC.** CSP does not govern WebRTC (Chromium has no `webrtc-src`) and `webRequest`
  does not see it, so a page could still reach a STUN/TURN server. Candidates:
  `webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')` on the app window, or
  removing `RTCPeerConnection` before the page's scripts run. Task previews have the same gap.
- **DNS prefetch and rebinding.** Prefetch can leak a host name lookup. Rebinding (a name
  that resolves to a public address for the guard and a private one for Chromium) needs
  pinning the resolved address or checking it again once the connection is made.

### Rendering

- **iOS name resolution.** The phone's rule list cannot see where a name resolves, so a
  public name pointing at a private address gets through there. Closing it needs a proxy
  or a resolver check WebKit does not offer to apps.
- **Directives in messages.** Router and worker replies draw `::app` only; other directives
  stay text, since a message has no files folder of its own yet.
- **Click to run.** Pages run as soon as the note opens. A setting could hold synced or
  agent-written pages until the user clicks.

### More directives

- **`::nsh`.** An nsh (nsh.dev) app shown through its web player. It may start with the
  in-browser compiler and add a precompile step through the CLI later.
- **Container directives.** `:::name` blocks with a Markdown body, such as callouts or
  columns, drawn natively on the Mac and on iOS.
