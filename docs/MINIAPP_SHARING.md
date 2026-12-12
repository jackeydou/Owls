# Mini App Sharing

Users share mini apps with each other as one signed `.owltoapp` file, sent any way they
like (chat, mail, AirDrop). Code: `apps/owlto-client/src/main/miniapps/share.ts` (format and
checks) and `sharing.ts` (key, export, import). Tests:
`apps/owlto-client/tests/admin/miniapp-share.test.mjs`.

## Trust Model

- **Source only.** A share carries `owlto.app.json` and the allowed files under `src/`
  (code, styles, data, images, fonts; no hidden files, links, or `..`). Never `.owlto/`
  build output, `node_modules`, `dist/`, or scripts. The receiver always builds the app
  itself with Owlto's bundled esbuild and shared runtime. Apps have no npm dependencies,
  so there is no intermediate artifact or dependency to poison.
- **Integrity and author.** `digest` is `sha256` over each `path\0sha256(file)\n`, sorted by
  path. The author's Ed25519 key signs `["owlto-app-share-v1", appId, authorName, digest]`.
  Import checks paths, sizes, digest, signature, and manifest before showing anything, and
  refuses the file on the first failure. Each Mac has one signing key
  (`miniapp_share_key`, private half encrypted with safeStorage), separate from the Remote
  Router key. The import dialog shows a 16-digit fingerprint of the key to compare.
- **A signature is not a safety check.** An imported app starts like a new one: no
  capabilities granted, no hosts approved, no hotkey, default AI limits. An id that is taken
  gets a numbered one (`notes-2`), and rows left for that id in owlto.db are cleared first, so
  it never inherits another app's grants or data. Nothing from the sharer's owlto.db
  (storage, grants, settings, AI log) is ever exported.
- **Provenance.** The imported app's folder gets `.owlto/source.json` (shared id, digest,
  author name and key, import time).

## Format

```json
{
  "format": 1,
  "app": { "id": "translator" },
  "author": { "name": "Yanlin", "key": "<32-byte Ed25519 public key, base64url>" },
  "files": { "owlto.app.json": "<base64>", "src/main.tsx": "<base64>" },
  "digest": "sha256:<hex>",
  "signature": "<base64url>"
}
```

JSON rather than an archive, so there is nothing to unpack outside the app folder. Limits: 8 MB
file, 5 MB of source, 300 files.

## Later

- Updates: same id and same key replaces the app after showing changed files; new
  capabilities or hosts need a new yes; a different key only installs as another app.
- Optional AI review of the source before installing.
- Share links through a file service: the link carries the expected key and digest, and the
  upload is encrypted with a key kept only in the link's fragment.
