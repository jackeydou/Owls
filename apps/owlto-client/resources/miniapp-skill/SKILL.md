---
name: owlto-mini-app
description: Make or change an Owlto mini app, a small web app that runs inside Owlto in its own window or a floating panel. Covers the folder layout, the manifest and its permissions, what an app may import, styling with Owlto's theme, the @owlto/app SDK (AI, storage, system access), building, and reporting the app.
---

# Owlto mini apps

A mini app is a small web app that runs inside Owlto, in its own window or in a floating panel.
Owlto builds it with
its own bundler and runs it in a sandboxed frame. Each app is one folder in the Apps folder;
the folder name is the app id.

## Workflow

1. New app: call `app_create` with an id (lowercase words joined by hyphens) and a name in the
   user's language. To change an app, edit its folder in place; `app_list` shows the apps.
2. Write the app (see below).
3. Call `app_build`. Fix every error in its log and build again until `ok` is true.
4. Report it with an app artifact: `{"kind": "app", "ref": "<app id>", "title": "<name>"}`.
   The user opens it from that card or from the Mini apps list in Owlto's sidebar. To point
   at an app in a note or a message, write `::app{id="<app id>"}` on a line of its own; Owlto
   shows it as a card that opens the app.

Change only the app the task is about. Never edit `.owlto/` (build output) or
`src/owlto-env.d.ts` (types Owlto provides).

## Folder

```
<app id>/
  owlto.app.json      the manifest
  src/main.tsx        the entry; must exist and render into #root
  src/App.tsx         components, any number of files
  src/App.module.css  styles
  src/owlto-env.d.ts  types for the SDK and CSS modules (Owlto's)
```

`owlto.app.json`:

```json
{
  "name": "English Grammar",
  "permissions": ["ai"],
  "surfaces": { "window": { "size": { "width": 420, "height": 600 } } }
}
```

- `name` is required. `size` is the window's content size in points, 320 to 1600; leave it out
  for 420 × 600.
- `surfaces.panel` instead of `surfaces.window` makes the app a floating panel, like a launcher:
  `{ "panel": { "size": { "width": 680, "height": 420 } } }` (width 320 to 1200, height 320 to
  900; 680 × 420 if left out). A panel shows over every app, centered on the user's screen, with
  no title bar, and hides when the user clicks elsewhere or presses Escape. Choose it for quick
  tools the user calls up, uses, and dismisses: a lookup, a converter, a quick note. Choose a
  window for anything the user works in for a while. The user can give either kind a global
  hotkey in the app's settings; the app does not choose one.
- `permissions` lists what the app needs from Owlto: `"ai"` for `owlto.ai`, `"network"` to
  reach the hosts in `network.hosts`, and for `owlto.system`: `"selection"` to read the selected
  text, `"insert"` to write into another app, and `"screen"` to capture the screen. Declare only
  what the app uses; a call whose permission is missing is refused.
- `network.hosts` (with `"network"`) names up to 20 HTTPS hosts the app may `fetch` from or load
  images from, such as `"api.example.com"` or `"*.example.com"`. Hostnames only: no scheme,
  path, port, IP address, or localhost. The user turns on each host in the app's settings, so
  the app must still work, with a clear message, while a host is off.
- `ai.suggested` (optional) suggests an agent and model, such as
  `{ "agent": "claude-code", "model": "haiku" }`. Agents: `claude-code`, `codex`, `cursor`,
  `antigravity`. Owlto only shows it to the user as a suggestion; it never switches by itself.

A manifest Owlto cannot read fails the build, and the log names the field.

## What an app can use

- Imports: `react`, `react-dom/client`, `@owlto/app`, and the app's own files. Nothing else:
  there is no npm install and no node_modules. Write small helpers yourself instead of adding a
  package.
- No network by default: `fetch`, WebSockets, CDNs, and remote images or fonts are blocked.
  Only HTTPS hosts declared in the manifest and allowed by the user are reachable, and only
  with `fetch` and images. Put other assets and data in the app's files, and use `owlto.ai` for
  anything that needs a model.
- No `localStorage` or cookies (the frame has no origin); use `owlto.storage`.
- TypeScript and TSX are fine; the bundler strips types without checking them.

## Styling

Write plain CSS in CSS Modules (`*.module.css`, imported as `styles` and used as
`className={styles.title}`). No Tailwind or other CSS frameworks. Use Owlto's theme variables so
the app matches Owlto in light and dark mode:

| Variable | Use |
|---|---|
| `--owl-bg` | page background |
| `--owl-fg` | text |
| `--owl-muted` | secondary text |
| `--owl-border` | borders and dividers |
| `--owl-accent` | buttons, links, highlights |
| `--owl-radius` | corner radius |
| `--owl-space` | base spacing unit (8px) |
| `--owl-font` | the system font |

These follow Owlto's own theme setting, not only macOS's, and change while the app runs, so
use the variables rather than `prefers-color-scheme`. Colors of your own that differ by theme go
under `:root[data-theme="dark"]` (Owlto marks the page with `data-theme`).

Keep layouts simple and readable at the window's size. Buttons need visible hover and pressed
states, and async work needs a visible busy state.

## The SDK

```tsx
import { owlto } from '@owlto/app'

const text = await owlto.ai.complete('Translate "good morning" into French.')

const analysis = await owlto.ai.json<{ subject: string; verb: string }>(
  `Find the subject and verb of: ${sentence}`,
  {
    type: 'object',
    properties: { subject: { type: 'string' }, verb: { type: 'string' } },
    required: ['subject', 'verb']
  },
  { system: 'You are an English grammar teacher.' }
)

await owlto.storage.set('history', [...history, entry])
const saved = await owlto.storage.get<Entry[]>('history')
```

- `owlto.ai.complete(prompt, { system, images, onText })` resolves to the model's text. With
  `onText`, the answer streams: it is called with the whole text so far as the model writes it.
  Use it for long answers so the user sees progress.
- `owlto.ai.json(prompt, schema, { system, images })` resolves to a value matching the JSON
  Schema. It does not stream.
- `images` takes up to 4 `data:image/...;base64,` URLs (PNG, JPEG, GIF, or WebP, 5 MB each),
  for example from a file input read with `FileReader.readAsDataURL`.
- `owlto.storage.get / set / delete / keys` keep this app's data; values are any JSON.
- `owlto.system` acts on the app the user was in when they opened this one with its hotkey.
  Opened from Owlto's own list there is none: `frontmostApp()` and `selection()` resolve to
  null and `insertText()` rejects, so say what to do instead (select text, then press the
  hotkey).
  - `frontmostApp()` resolves to `{ name, bundleId }` of that app, or null. No permission.
  - `selection()` resolves to the text selected there, or null when nothing is selected or the
    app does not report it (Chrome pages and many Electron apps don't). Always offer a text
    field as the fallback. Needs `"selection"`.
  - `insertText(text)` hides the panel and types `text` at the cursor in that app, through the
    clipboard, which Owlto restores. Needs `"insert"`. Use it for a "Replace" or "Insert"
    button, after the user has seen the text.
  - `captureScreen()` resolves to `{ image, width, height }`, a JPEG data URL of the screen
    under the pointer without this app, ready for `owlto.ai` `images`. Needs `"screen"`.
  - The first call of each asks the user, and Owlto itself needs macOS Accessibility (selection,
    insert) or Screen Recording (screen) access; without it the call rejects with a reason and
    Owlto offers System Settings. A panel app that reads the selection usually does it in its
    `open` listener.
- `owlto.theme()` returns Owlto's theme, `'light'` or `'dark'`, and `owlto.locale()` its
  language, `'en'` or `'zh-CN'`. `owlto.on('theme', listener)` and `owlto.on('locale', listener)`
  fire when the user changes them. Write the app's own text in the language the user asked for;
  use `locale()` for what should follow Owlto, such as the language AI answers are written in.
- `owlto.on('open', listener)` fires each time Owlto shows a panel app, with
  `{ appId, app }`, where `app` is the same as `frontmostApp()`. A panel keeps its state
  while hidden, so use it to focus the main input and select its text, or to refresh data.
  Panels give keyboard focus to the app when they show. An app that uses Escape itself (to
  close a menu, say) calls `event.preventDefault()` on that keydown, so the panel stays open.

The first AI call asks the user to allow it, so any SDK call can reject: the app does not
declare `"ai"`, the user declined, no agent is connected, the app reached the user's limit of
AI requests per minute or per day, or the model's answer did not fit the schema. Catch errors and show them in
the app, with a way to try again. AI calls take seconds; show progress while one runs.
