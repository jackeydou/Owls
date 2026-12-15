# Mini App Sharing

Users share mini apps with each other as one signed `.owltoapp` file, sent any way they
like (chat, mail, AirDrop). Code: `packages/owlto-sdk/src/core/miniapps/share.ts` (format and
checks) and `sharing.ts` (key, export, import). Tests:
`apps/owlto-client/tests/admin/miniapp-share.test.mjs`.

## Trust Model

- **Source only.** A share carries `owlto.app.json` and the allowed files under `src/`
  (code, styles, data, images, fonts; no hidden files, links, or `..`). Never `.owlto/`
  build output, `node_modules`, `dist/`, or scripts. The receiver always builds the app
  itself with Owlto's bundled esbuild and shared runtime. Apps have no npm dependencies,
  so there is no intermediate artifact or dependency to poison.
- **Integrity and author.** `digest` is `sha256` over each `path\0sha256(file)\n`, sorted by
  path. The author's Ed25519 key signs
  `["owlto-app-share-v1", appId, exportedAt, authorName, digest]`.
  Import checks paths, sizes, digest, signature, and manifest before showing anything, and
  refuses the file on the first failure. Each Mac has one signing key
  (`miniapp_share_key`, private half encrypted with safeStorage), separate from the Remote
  Router key. The import dialog shows a 16-digit fingerprint of the key to compare.
- **A signature is not a safety check.** An imported app starts like a new one: no
  capabilities granted, no hosts approved, no hotkey, default AI limits. An id that is taken
  gets a numbered one (`notes-2`), and rows left for that id in owlto.db are cleared first, so
  it never inherits another app's grants or data. Nothing from the sharer's owlto.db
  (storage, grants, settings, AI log) is ever exported.
- **Provenance.** The imported app's folder gets `.owlto/source.json` (shared id, export
  time, digest, author name and key, import time).

## Updates

- A file updates an installed app when that app was imported from the same shared id signed
  by the same key (read from its `source.json`). A different key, or an app the user made
  themselves, never matches: the file installs as another app.
- Only a later `exportedAt` updates; the same or an earlier one is refused (`notNewer`), so an
  old version cannot be slipped back in. `exportedAt` is signed.
- The dialog shows what the new version newly asks for (marked New), how many files it adds,
  changes, and drops, and warns when the installed source was changed on this Mac.
- Updating swaps the folder by rename and keeps the old one aside until the new version
  builds; a failed build puts the old one back. Storage, settings, hotkey, and grants stay.
  Newly declared capabilities and hosts start not allowed; grants and approved hosts the new
  version no longer declares are dropped.

## Format

```json
{
  "format": 2,
  "app": { "id": "translator", "exportedAt": "2026-12-12T18:00:00.000Z" },
  "author": { "name": "Yanlin", "key": "<32-byte Ed25519 public key, base64url>" },
  "files": { "owlto.app.json": "<base64>", "src/main.tsx": "<base64>" },
  "digest": "sha256:<hex>",
  "signature": "<base64url>"
}
```

JSON rather than an archive, so there is nothing to unpack outside the app folder. Limits: 8 MB
file, 5 MB of source, 300 files.

## Later

- Optional AI review of the source before installing.
- Share links through a file service: the link carries the expected key and digest, and the
  upload is encrypted with a key kept only in the link's fragment.
