// Builds the Owlto website into dist/. Zero dependencies.
//   node build.mjs                 build once
//   node build.mjs --preview       also build the storybook/ redesign, which never deploys
//   node build.mjs --serve         build and serve dist/, rebuilding on each page request
//   node build.mjs --serve --port 4400
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHANGELOG_ROUTE, changelogFeed, loadChangelog, renderChangelog } from './src/changelog.mjs'
import en from './src/content/en.mjs'
import { checkDocs, docsText, docUrl, loadDocs, renderDoc } from './src/docs.mjs'
import { loadLegal, renderLegal } from './src/legal.mjs'
import { renderPage } from './src/page.mjs'
import { DOWNLOAD_URL, ISSUES_URL, LOCALE, REPO_URL, SITE_URL } from './src/site.mjs'
import { renderStorybook, STORYBOOK_ROUTE } from './src/storybook.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const dist = path.join(here, 'dist')
const resources = path.join(here, '../owlto-client/resources')

// Crawlers that feed AI answer engines. They are allowed like everyone else;
// naming them documents the intent and makes it easy to change per bot.
const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'Claude-User',
  'PerplexityBot',
  'Perplexity-User',
  'Google-Extended',
  'Applebot-Extended',
  'Bytespider',
  'CCBot'
]

function write(file, contents) {
  const target = path.join(dist, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, contents)
}

// Shared with the desktop's Hand-drawn skin. The site's own art is in public/assets.
const SHARED_ART = ['caveat-brush.woff2', 'caveat-brush-LICENSE.txt', 'grain.svg', 'underline.svg']

function copyBrandAssets() {
  for (const file of SHARED_ART) {
    cpSync(path.join(resources, 'hand-drawn', file), path.join(dist, 'assets/hand-drawn', file))
  }
}

function robots() {
  return `${['*', ...AI_CRAWLERS].map((agent) => `User-agent: ${agent}\nAllow: /\n`).join('\n')}
Sitemap: ${SITE_URL}/sitemap.xml
`
}

// One <url> per page.
function sitemap(lastmod, docs, legal, releases) {
  const pages = [
    { route: '', updated: lastmod },
    { route: CHANGELOG_ROUTE, updated: releases[0].date },
    ...docs,
    ...legal
  ]
  const urls = pages.map(
    ({ route, updated }) => `  <url>
    <loc>${SITE_URL}/${route}</loc>
    <lastmod>${updated ?? lastmod}</lastmod>
  </url>`
  )
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`
}

// llms.txt: a short, link-first summary for language models (https://llmstxt.org).
function llms(t, docs) {
  const docLinks = docs
    .filter((doc) => doc.slug)
    .map((doc) => `- [${doc.title}](${docUrl(doc)}): ${doc.description}`)
    .join('\n')
  return `# Owlto

> ${t.meta.description}

${t.faq.items[0].a}

- Platform: macOS 13 Ventura or later, Apple silicon (M1 or later)
- License: open source (AGPL-3.0)
- Works with: Claude Code, Codex, Cursor, Antigravity (installed and signed in by the user). All four run workers, and each thread picks which one runs its Router. Model tiers decide which agent, model, and effort the Router uses for easy and hard tasks.

## Docs

- [Documentation home](${SITE_URL}/docs/): every guide, grouped by task
${docLinks}

## Links

- [Website](${SITE_URL}/): product overview, features, and FAQ
- [Changelog](${SITE_URL}/${CHANGELOG_ROUTE}): what changed in each release, newest first
- [Full text for LLMs](${SITE_URL}/llms-full.txt): every feature, the setup steps, the FAQ, and the docs in one file
- [Download](${DOWNLOAD_URL}): direct download of the latest stable .dmg
- [Source code](${REPO_URL}): GitHub repository and README
- [Issues](${ISSUES_URL}): bug reports and feature requests
- [Support](${SITE_URL}/support/): help for the Mac and iPhone apps, and how to reach the developers
- [Privacy policy](${SITE_URL}/privacy/): what the Owlto apps, relay, and website collect
`
}

function llmsFull(t, docs) {
  const caps = ['tiers', 'board', 'memory', 'mini']
    .map((id) => `- **${t.caps[id].label}.** ${t.caps[id].title} ${t.caps[id].text}`)
    .join('\n')
  const how = t.demo.steps
    .map((step, index) => `${index + 1}. **${step.title}.** ${step.text}`)
    .join('\n')
  const steps = t.start.steps
    .map((step, index) => `${index + 1}. **${step.title}.** ${step.text}`)
    .join('\n')
  const agents = t.start.agents.map((agent) => `- ${agent.name}: \`${agent.command}\``).join('\n')
  const faq = t.faq.items.map((item) => `### ${item.q}\n\n${item.a}`).join('\n\n')
  return `# Owlto

> ${t.meta.description}

${t.hero.sub}

Website: ${SITE_URL}/
Download: ${DOWNLOAD_URL}
Source: ${REPO_URL}

## ${t.chaos.kicker}

${t.chaos.body}

## ${t.demo.kicker}

${how}

## ${t.caps.title}

${caps}

## ${t.caps.fleet.title}

${t.caps.fleet.text}

${t.caps.fleet.cards.map((card) => `- **${card.title}${card.channel ? ` (${t.caps.fleet.channel})` : ''}.** ${card.text}`).join('\n')}

## ${t.start.kicker}

${t.start.body}

${steps}

Agent install commands:

${agents}

## ${t.trust.kicker}

${t.trust.items.map((item) => `- **${item.title}.** ${item.text}`).join('\n')}

${t.trust.caution}

## ${t.faq.kicker}

${faq}

# ${t.docs.label}

${docsText(docs)}
`
}

function manifest() {
  return JSON.stringify(
    {
      name: 'Owlto',
      short_name: 'Owlto',
      description: en.meta.description,
      start_url: './',
      display: 'browser',
      background_color: '#FFF9ED',
      theme_color: '#FFF9ED',
      icons: [
        { src: 'assets/favicon.png', sizes: '96x96', type: 'image/png' },
        { src: 'assets/logo.png', sizes: '512x512', type: 'image/png' }
      ]
    },
    null,
    2
  )
}

function notFound() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found · Owlto</title>
<meta name="robots" content="noindex">
<link rel="stylesheet" href="/assets/styles.css">
<style>
  body { min-height: 100vh; display: grid; place-items: center; text-align: center; }
  img { margin: 0 auto; }
  h1 { font: 400 5rem/1 var(--display); margin: 0 0 8px; }
  a { font-weight: 700; }
</style>
</head>
<body><main><img src="/assets/logos/peek.webp" width="96" height="96" alt=""><h1>Hoo?</h1><p>This page flew away. <a href="${SITE_URL}/">Back to Owlto</a></p></main></body>
</html>
`
}

export function build({ preview = false } = {}) {
  rmSync(dist, { recursive: true, force: true })
  cpSync(path.join(here, 'public'), dist, { recursive: true })
  copyBrandAssets()

  const { version } = JSON.parse(
    readFileSync(path.join(here, '../owlto-client/package.json'), 'utf8')
  )
  const docs = loadDocs(LOCALE, en.docs.groupOrder)
  checkDocs(docs)
  const legal = loadLegal(LOCALE)
  const releases = loadChangelog()
  const context = { t: en, locale: LOCALE, docs }
  write('index.html', renderPage({ ...context, version }))
  for (const doc of docs) write(`${doc.route}index.html`, renderDoc({ ...context, doc }))
  write(`${CHANGELOG_ROUTE}index.html`, renderChangelog({ ...context, releases }))
  for (const page of legal) write(`${page.route}index.html`, renderLegal({ ...context, page }))
  if (preview) {
    cpSync(path.join(here, 'storybook'), path.join(dist, 'assets/storybook'), { recursive: true })
    write(`${STORYBOOK_ROUTE}index.html`, renderStorybook(context))
  }
  write('robots.txt', robots())
  write('sitemap.xml', sitemap(new Date().toISOString().slice(0, 10), docs, legal, releases))
  write('llms.txt', llms(en, docs))
  write('llms-full.txt', llmsFull(en, docs))
  write(`${CHANGELOG_ROUTE}feed.xml`, changelogFeed(en, releases))
  write('site.webmanifest', manifest())
  write('404.html', notFound())
  // The Chinese pages were removed; send their old links to the English ones.
  write('_redirects', '/zh / 301\n/zh/* /:splat 301\n')
  // GitHub Pages: serve files as-is, without Jekyll processing.
  write('.nojekyll', '')
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json'
}

function serve(port) {
  const self = fileURLToPath(import.meta.url)
  createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost')
    const relative = pathname.endsWith('/') ? `${pathname}index.html` : pathname
    const file = path.join(dist, path.normalize(decodeURIComponent(relative)))
    if (!file.startsWith(dist)) {
      response.writeHead(403).end()
      return
    }
    try {
      // Rebuild in a child process on page loads so edits to the ES modules
      // (which this process has already cached) are picked up.
      if (file.endsWith('.html'))
        execFileSync(process.execPath, [self, '--preview'], { stdio: 'inherit' })
      const body = readFileSync(file)
      response.writeHead(200, {
        'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store'
      })
      response.end(body)
    } catch {
      response.writeHead(404, { 'content-type': 'text/html; charset=utf-8' })
      response.end(notFound())
    }
  }).listen(port, '127.0.0.1', () => {
    console.log(`Owlto website: http://127.0.0.1:${port}/`)
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  build({ preview: args.includes('--preview') || args.includes('--serve') })
  if (args.includes('--serve')) {
    const flag = args.indexOf('--port')
    serve(flag === -1 ? 4321 : Number(args[flag + 1]))
  } else {
    console.log(`Built ${path.relative(process.cwd(), dist) || 'dist'}`)
  }
}
