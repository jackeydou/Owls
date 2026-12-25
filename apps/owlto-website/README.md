# Owlto website

The marketing site for Owlto: a zero-dependency static site in
English, shipped as plain HTML that search engines and AI answer engines can read
without running JavaScript.

## Commands

Run from the repo root:

```bash
pnpm --filter owlto-website dev     # build + serve on http://127.0.0.1:4321, rebuilds on reload
pnpm --filter owlto-website build   # write the site to apps/owlto-website/dist
pnpm --filter owlto-website check   # build, then check links, anchors, canonicals, and the sitemap
pnpm --filter owlto-website og      # re-render og.png (needs Google Chrome)
pnpm --filter owlto-website deploy:cf   # build, then deploy dist/ to Cloudflare
```

## Hosting

The site runs on Cloudflare Workers static assets as the `owlto` Worker
(`wrangler.jsonc`), at <https://owlto.dev>. The custom domain is the `routes`
entry in `wrangler.jsonc`; the Worker is also reachable at
`owlto.libertylab.workers.dev`, and every page points its canonical link at
`owlto.dev`. `deploy:cf` needs a one-time `pnpm dlx wrangler login` on the
machine that deploys. There is no automatic deploy: merging to `main` does not
publish the site.

To change the domain, edit the `routes` entry, set `SITE_URL` in
`src/site.mjs` to the new origin, and deploy again.

`dist/` is a plain static folder with relative asset links, so it can also be
hosted on any other static host or CDN.

## Layout

- `src/site.mjs`: site constants. **`SITE_URL` must match the origin the site is
  served from.** Canonical links, the sitemap, Open Graph URLs,
  JSON-LD, and `llms.txt` all derive from it.
- `src/content/en.mjs`: all copy. Keep the
  facts in sync with the root `README.md`.
- `src/page.mjs`: the home page template, plus the shared header and footer.
  `src/owl.mjs`: the interactive hero and the portraits in the demos. The home
  page and social preview use the same hero template. Run `pnpm --filter
  owlto-website og` after changing the artwork, headline, or typography.
- `src/docs/en/*.md`: the docs pages, one Markdown file per page (see
  below). `src/docs.mjs` loads and renders them; `src/markdown.mjs` is the small
  Markdown renderer they use.
- `src/changelog.mjs`: the changelog page at `/changelog/`
  plus the Atom feed at `/changelog/feed.xml`, all built from the repository's
  root `CHANGELOG.md` (see below).
- `public/assets/`: `styles.css`, `app.js`, the rendered `og.png`, and the brand
  icons, made from the app's logos in `apps/owlto-client/resources/app-logos`:
  `favicon.png` and `logos/peek.webp` (header), `logos/flip.webp` (footer), and
  `logo.png`, the full-bleed Owl Circle for touch icons and structured data.
- `src/storybook.mjs`, `src/sketch.mjs`, `src/content/storybook.mjs`, and
  `storybook/`: a storybook redesign of the home page, for review. `dev` serves it at
  `/storybook/`, and `node build.mjs --preview` builds it; a plain
  build, and so a deploy, leaves it out.
- `build.mjs`: renders `/` and every docs page under `/docs/`, copies the shared
  illustrations, paper texture, and locally hosted Caveat Brush font (SIL OFL)
  from `apps/owlto-client/resources`, and writes the discovery files below.
  The site's own art is in `public/assets/owls` (the desktop's painted owls at 560px;
  the `-face` files have no eyes, and `src/owl.mjs` draws moving pupils at the eye
  positions it lists, so keep the two aligned) and `public/assets/art` (the hero's sky
  and branch). Colors in `styles.css` follow the desktop's `skin-doodle.css`.

## SEO and AEO output

| File | Purpose |
| --- | --- |
| `index.html` | Pre-rendered page with canonical, Open Graph, and Twitter tags |
| `docs/**/index.html` | Docs pages with the same tags, a breadcrumb, and an "On this page" outline |
| JSON-LD in each page | Home: `SoftwareApplication`, `FAQPage`, `HowTo`, `Organization`, `WebSite`, `SoftwareSourceCode`. Docs: `TechArticle` (or `CollectionPage` for the docs home) and `BreadcrumbList` |
| `sitemap.xml` | Every page |
| `_redirects` | Sends links to the removed Chinese pages (`/zh/...`) to the English ones |
| `robots.txt` | Allows all crawlers, names the AI crawlers explicitly, links the sitemap |
| `llms.txt`, `llms-full.txt` | Link-first summary and full text for language models |

The FAQ, the comparison table, and the "What is Owlto?" answer are written as
short, self-contained statements so answer engines can quote them. When a fact
changes (supported agents, system requirements, license), update the content
files and rebuild; the HTML, JSON-LD, and `llms*.txt` stay in sync.

## Docs

Each docs page is a Markdown file in `src/docs/en/`; the build fails if a
`related` page doesn't exist, or if a `/docs/...` link points at a missing page.
`index.md` is the docs home at `/docs/`; `quickstart.md` becomes
`/docs/quickstart/`.

Frontmatter:

```yaml
title: Page title, also the <title> and the H1
navTitle: Short title for the sidebar, cards, and footer
description: One sentence that says what the page covers (meta description)
group: start | guides | concepts | reference
order: 1            # position inside the group
updated: 2026-11-16 # date the page was last checked against the app
related: quickstart, troubleshooting   # optional, shown at the end of the page
footer: true        # optional, list the page in the site footer
```

The Markdown subset: `##`/`###` headings, paragraphs, `-` and `1.` lists,
fenced code blocks (rendered with a copy button), pipe tables, `> **Note:**`
callouts (also Tip, Warning, Important), `**bold**`,
`` `code` ``, and links. Write site links from the root, such as
`/docs/quickstart/#step-2-ask-the-router`.

Docs describe the app as it is: check behavior and UI labels against
`apps/owlto-client` (and its i18n files for the exact labels) before writing, and bump `updated` when you re-check a page.

## Changelog

The changelog page has no copy of its own: the build reads the root
`CHANGELOG.md`, which release PRs already compose. Each `## <version>` section
(CalVer, `YEAR.MONTH.DDNN[-beta.N]`) becomes one release dated from its version;
`Unreleased` and other headings are skipped. `### Highlights` lead each release,
and `### Changes` and `### Fixes` fold under "All changes" (open for the latest
release). Trailing PR numbers such as `(#182)` are dropped, and an `Area:`
prefix becomes a small label.
Redeploy the site after a release so the page picks up the new version.
