---
name: owlto-mini-app
description: Make or change an Owlto mini app, a small web app that runs inside Owlto in its own window. Covers the folder layout, what an app may import, styling with Owlto's theme, the @owlto/app SDK (AI, storage), building, and reporting the app.
---

# Owlto mini apps

A mini app is a small web app that runs inside Owlto, in its own window. Owlto builds it with
its own bundler and runs it in a sandboxed frame. Each app is one folder in the Apps folder;
the folder name is the app id.

## Workflow

1. New app: call `app_create` with an id (lowercase words joined by hyphens) and a name in the
   user's language. To change an app, edit its folder in place; `app_list` shows the apps.
2. Write the app (see below).
3. Call `app_build`. Fix every error in its log and build again until `ok` is true.
4. Report it with an app artifact: `{"kind": "app", "ref": "<app id>", "title": "<name>"}`.
   The user opens it from that card or from the Mini apps list in Owlto's sidebar.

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
{ "name": "English Grammar", "surfaces": { "window": { "size": { "width": 420, "height": 600 } } } }
```

`size` is the window's content size in points, 320 to 1600; leave it out for 420 × 600.

## What an app can use

- Imports: `react`, `react-dom/client`, `@owlto/app`, and the app's own files. Nothing else:
  there is no npm install and no node_modules. Write small helpers yourself instead of adding a
  package.
- No network: `fetch`, WebSockets, CDNs, and remote images or fonts are blocked. Put images and
  data in the app's files, and use `owlto.ai` for anything that needs a model.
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

- `owlto.ai.complete(prompt, { system })` resolves to the model's text.
- `owlto.ai.json(prompt, schema, { system })` resolves to a value matching the JSON Schema.
- `owlto.storage.get / set / delete / keys` keep this app's data; values are any JSON.
- `owlto.on('open', listener)` fires when Owlto shows the app from a hotkey.

The first AI call asks the user to allow it, so any SDK call can reject: the user declined, no
agent is connected, or the model's answer did not fit the schema. Catch errors and show them in
the app, with a way to try again. AI calls take seconds; show progress while one runs.
