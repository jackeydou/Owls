# OpenArtifacts

Owlto can connect to an [OpenArtifacts](https://github.com/Brevilabs/OpenArtifacts)
server the user runs or picked. Agents then publish HTML pages there, update them at the
same link, and read and answer the comments readers leave. Owlto has no default server:
the user enters the address in **Settings → Developer tools → OpenArtifacts**, or on a
Linux server with `owlto openartifacts login <server>`.

## Connection

- One connection per device: a server address and one credential, stored encrypted in the
  credentials table (`openartifacts`), like the GitHub connection. The address lives in
  the same encrypted row, not in settings, because it only means something together with
  the credential.
- Two ways to sign in (`packages/owlto-sdk/src/core/openartifacts/auth.ts`):
  - **Browser sign-in**: the server's device flow (`POST /device/code`, then polling
    `POST /device/token` on the interval it gives). It needs a server with Google, GitHub,
    or email sign-in; a server without one answers 404, shown as "no browser sign-in".
  - **Publisher key**: for a self-hosted server that only has keys seeded in its D1
    `publishers` table. Owlto checks the key with `GET /api/v1/docs?limit=1` before
    keeping it.
- Before either, `GET /health` must answer `{"ok": true}`, so a typo is reported as "not
  an OpenArtifacts server". Addresses are https, or plain http on this machine only.
- A 401 from any tool call forgets the credential and shows "connect again".
- Signing out forgets the credential here. A device token stays listed on the server until
  the user revokes it there.

## Agent tools

`packages/owlto-sdk/src/core/openartifacts/tools.ts`. The Router and every worker get the
same six tools while a connection exists; agents never see the credential.

| Tool | What it does |
| --- | --- |
| `openartifacts_publish` | New page (`POST /api/v1/private-docs`, or `/api/v1/docs` with `access: "public"`), or a new version with `docId` (`PUT`). |
| `openartifacts_list` | The account's pages, newest first, 50 a page with a cursor. |
| `openartifacts_read` | The latest HTML of a page, cut at 200,000 characters. |
| `openartifacts_comments` | Comment threads (`open` by default). |
| `openartifacts_reply` | A reply on a thread, and optionally resolve it with the version that addressed it. |
| `openartifacts_comment` | A new thread on a quoted passage. |

- New pages are private unless the user asked for a public one. When a server has no
  private pages, the private route answers 404 and nothing is published; the tool never
  falls back to a public page.
- A worker passes the page as `html`, or as `file`: an `.html` file inside its own task
  artifacts folder ([TASK_PREVIEWS.md](TASK_PREVIEWS.md)), checked the same way previews
  are. Nothing else on disk can be published. The Router has no folder and passes `html`.
- Comment writes carry `OpenArtifacts-Agent: Owlto (<agent>)` (the Router: `Owlto
  Router`), so readers see which agent wrote them.
- Deleting (unsharing) a page and changing who can open it are not agent tools; the user
  does that on the server's own pages.

## Not built yet

- A list of published pages inside Owlto, and comment follow-ups that wake the worker
  that published a page (like pull request follow-ups).
- Sharing tools (invite people, switch private/public).
