import HOME, { APPROVAL_WAVE } from './content/home.mjs'
import { esc, json } from './escape.mjs'
import { owlImg, owlSvg } from './owl.mjs'
import { ICONS } from './page.mjs'
import {
  CONTRIBUTING_URL,
  DOWNLOAD_URL,
  ISSUES_URL,
  LICENSE_URL,
  RELEASES_URL,
  REPO_URL,
  SITE_URL
} from './site.mjs'
import { branch, frame, hill, rule, treeline, trunk, wire } from './sketch.mjs'

// The home page: one day with the owls, from asking in the afternoon, through the
// night shift in the tree, to everyone asleep.

const download = (label, className = '') =>
  `<a class="press ${className}" href="${DOWNLOAD_URL}" rel="noopener">${ICONS.apple}<span>${esc(label)}</span></a>`

// Feature names for the structured data; ids are keys of `t.caps`.
const CAP_IDS = ['tiers', 'board', 'memory', 'mini']

function head({ t, locale, version }) {
  const url = `${SITE_URL}/`
  const p = locale.prefix

  const software = {
    '@type': 'SoftwareApplication',
    '@id': `${SITE_URL}/#software`,
    name: 'Owlto',
    description: t.meta.description,
    url,
    applicationCategory: 'DeveloperApplication',
    applicationSubCategory: 'AI coding agent orchestrator',
    operatingSystem: 'macOS 13 or later (Apple silicon)',
    softwareVersion: version,
    downloadUrl: DOWNLOAD_URL,
    installUrl: DOWNLOAD_URL,
    releaseNotes: RELEASES_URL,
    license: 'https://www.gnu.org/licenses/agpl-3.0.html',
    inLanguage: 'en',
    image: `${SITE_URL}/assets/og.png`,
    screenshot: `${SITE_URL}/assets/og.png`,
    featureList: [...CAP_IDS.map((id) => t.caps[id].label), t.caps.fleet.label],
    sameAs: [REPO_URL],
    publisher: { '@id': `${SITE_URL}/#org` }
  }
  const graph = [
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#org`,
      name: 'Owlto',
      url: `${SITE_URL}/`,
      logo: `${SITE_URL}/assets/logo.png`,
      sameAs: [REPO_URL]
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: 'Owlto',
      url: `${SITE_URL}/`,
      inLanguage: locale.htmlLang,
      publisher: { '@id': `${SITE_URL}/#org` }
    },
    software,
    {
      '@type': 'SoftwareSourceCode',
      name: 'Owlto',
      codeRepository: REPO_URL,
      license: 'https://www.gnu.org/licenses/agpl-3.0.html',
      programmingLanguage: 'TypeScript',
      targetProduct: { '@id': `${SITE_URL}/#software` }
    },
    {
      '@type': 'FAQPage',
      '@id': `${url}#faq`,
      inLanguage: locale.htmlLang,
      mainEntity: t.faq.items.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a }
      }))
    },
    {
      '@type': 'HowTo',
      name: t.start.title,
      inLanguage: locale.htmlLang,
      step: t.start.steps.map((step, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name: step.title,
        text: step.text
      }))
    }
  ]

  return `<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(t.meta.title)}</title>
<meta name="description" content="${esc(t.meta.description)}">
<meta name="keywords" content="${esc(t.meta.keywords)}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Owlto">
<meta property="og:title" content="${esc(t.meta.title)}">
<meta property="og:description" content="${esc(t.meta.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE_URL}/assets/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(t.meta.ogAlt)}">
<meta property="og:locale" content="${locale.ogLocale}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(t.meta.title)}">
<meta name="twitter:description" content="${esc(t.meta.description)}">
<meta name="twitter:image" content="${SITE_URL}/assets/og.png">
<meta name="theme-color" content="#FCF9EF">
<meta name="color-scheme" content="light">
<link rel="icon" href="${p}assets/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="${p}assets/logo.png">
<link rel="manifest" href="${p}site.webmanifest">
<link rel="alternate" type="text/plain" href="${p}llms.txt" title="llms.txt">
<link rel="preload" href="${p}assets/hand-drawn/caveat-brush.woff2" as="font" type="font/woff2" crossorigin>
<script>document.documentElement.classList.add('js')</script>
<link rel="stylesheet" href="${p}assets/home.css">
<script type="application/ld+json">${json({ '@context': 'https://schema.org', '@graph': graph })}</script>
</head>`
}

export function cover({ t, p }) {
  const [first, second] = t.hero.title
  const sitters = (ids, from) =>
    ids
      .map(
        (id, i) =>
          `<span class="sitter sitter-${id}" style="--i:${from + i}" aria-hidden="true">${owlSvg(p, id)}</span>`
      )
      .join('')
  return `<header class="top">
  <a class="mark" href="#top"><img src="${p}assets/logos/peek.webp" width="40" height="40" alt=""><span>Owlto</span></a>
  <nav aria-label="${esc(t.nav.menu)}">
    <a href="#how">${esc(t.nav.how)}</a>
    <a href="#features">${esc(t.nav.features)}</a>
    <a href="#faq">${esc(t.nav.faq)}</a>
    <a href="docs/">${esc(t.nav.docs)}</a>
    <a href="${REPO_URL}" rel="noopener">${esc(t.nav.github)}</a>
  </nav>
</header>
<section class="cover" id="top">
  <h1>
    <span class="line" style="--i:0"><span>${esc(first)} <mark class="flip"><span class="flip-a">Owlto</span> <span class="flip-b">${esc(t.hero.auto)}</span></mark></span>${sitters(['router', 'claude-code', 'user'], 0)}</span>
    <span class="line" style="--i:1"><span>${esc(second)}</span>${sitters(['codex', 'cursor', 'antigravity'], 3)}</span>
  </h1>
  <div class="cover-ask">
    <p>${esc(t.hero.sub)}</p>
    <div class="row">${download(t.hero.cta)}<a class="quiet" href="#linux">${esc(t.hero.linux)}</a></div>
    <small>${esc(t.hero.ctaNote)}</small>
  </div>
</section>`
}

function pile({ t, s, p }) {
  return `<section class="pile" data-pile>
  <div class="pile-text">
    <h2>${esc(t.chaos.title.join(' '))}</h2>
    <p>${esc(t.chaos.body)}</p>
    <button class="press press-line" type="button" data-hand-over data-on="${esc(s.takeBack)}" data-off="${esc(s.handOver)}" aria-pressed="false" aria-controls="pile-stage"><span>${esc(s.handOver)}</span></button>
  </div>
  <div class="pile-stage" id="pile-stage">
    <div class="pile-you" aria-hidden="true">${owlImg(p, 'user', 210)}</div>
    <ul>
      ${t.chaos.alerts.map((alert, i) => `<li style="--n:${i}">${frame(20 + i, 210, 74)}<span>${esc(alert)}</span></li>`).join('\n      ')}
    </ul>
    <div class="pile-after">
      <p class="note note-you">${frame(31, 340, 90)}<span>${esc(t.chaos.you)}</span></p>
      <p class="note note-router">${frame(32, 340, 90)}${owlImg(p, 'router', 64)}<span>${esc(t.chaos.router)}</span></p>
    </div>
  </div>
</section>`
}

const LANTERN =
  '<svg class="lantern" viewBox="0 0 40 74" aria-hidden="true"><path class="lantern-cord" d="M20 0Q18 9 20 20"/><path class="lantern-glass" d="M10 28Q20 24 30 28L33 56Q20 62 7 56Z"/><path class="lantern-metal" d="M12 27Q20 14 28 27M6 57Q20 64 34 57M20 27V59"/></svg>'
const STAR =
  '<svg class="star" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 2Q22 16 37 19Q23 22 20 38Q17 23 3 20Q17 17 20 2Z"/></svg>'

function night({ t, s, p }) {
  const d = t.demo
  const [first] = d.scenarios
  const data = {
    scenarios: d.scenarios.map((item, i) => ({ ...item, approvalWave: APPROVAL_WAVE[i] })),
    text: { queued: d.queued, done: d.done, waiting: s.waiting },
    owls: `${p}assets/owls/`
  }
  return `<section class="night" id="how" data-night>
  ${treeline(7)}
  <div class="night-in">
    <div class="night-talk">
      <h2>${s.nightTitle.map(esc).join('<br>')}</h2>
      <p>${esc(s.nightText)}</p>
      <div class="asks" role="group" aria-label="${esc(d.try)}">
        ${d.scenarios.map((item, i) => `<button type="button" data-ask="${i}" aria-pressed="${i === 0}">${frame(40 + i, 260, 46)}<span>${esc(item.chip)}</span></button>`).join('\n        ')}
      </div>
      <div class="talk" aria-live="polite">
        <p class="say say-you" data-say="prompt"><b>${esc(s.you)}</b>${esc(first.prompt)}</p>
        <p class="say" data-say="plan"><b>Router</b>${esc(first.plan)}</p>
        <div class="say say-ask" data-say="approval" hidden>${frame(48, 380, 110)}<b>${esc(d.approvalTitle)}</b><code>${esc(first.approval.command)}</code><button class="press" type="button" data-approve><span>${esc(d.approve)}</span></button></div>
        <p class="say" data-say="handoff"><b>Router</b>${esc(first.handoff)}</p>
        <p class="say say-report" data-say="report"><b>Router</b>${esc(first.report)}<small>${esc(first.stats.join(' · '))}</small></p>
      </div>
      <p class="fine">${esc(s.legend)} ${esc(d.note)}</p>
    </div>
    <div class="tree">
      ${trunk(3)}
      <ol>
        ${first.workers
          .map(
            (worker, i) => `<li class="perch" data-perch data-state="done">
          <div class="perch-owl">${owlImg(p, worker.owl, 128)}${STAR}</div>
          ${branch(60 + i)}${LANTERN}
          <p><strong data-task>${esc(worker.task)}</strong><span data-who>${esc(worker.name)} · ${esc(worker.project)}</span><span class="log" data-log>${esc(worker.log.at(-1))}</span></p>
          <button class="press perch-ok" type="button" data-approve><span>${esc(d.approve)}</span></button>
        </li>`
          )
          .join('\n        ')}
      </ol>
    </div>
  </div>
  <script type="application/json" data-night-data>${json(data)}</script>
  ${hill(5)}
</section>`
}

function relief({ t, s, p }) {
  const { tiers, board, memory, mini } = t.caps
  const mark = (state) => `<i class="dot dot-${state}" aria-hidden="true"></i>`
  const states = ['done', 'working', 'waiting', 'done', 'working', 'done']
  let card = 0
  return `<section class="relief" id="features">
  <h2>${esc(t.caps.title)}</h2>
  <article class="tiers">
    <div class="words"><h3>${esc(tiers.title)}</h3><p>${esc(tiers.text)}</p></div>
    <ol class="steps-down">
      ${tiers.rungs
        .map(
          (rung, i) =>
            `<li style="--i:${i}">${[0, 1, 3].includes(i) ? `<em>${esc(tiers.tasks[i === 3 ? 2 : i])}</em>` : ''}${owlImg(p, rung.owl, 118)}${branch(80 + i)}<strong>${esc(rung.model)}</strong><span>${esc(rung.agent)}</span></li>`
        )
        .join('\n      ')}
    </ol>
  </article>
  <div class="relief-pair">
    <article class="board">
      <div class="board-map">
        ${board.columns
          .map(
            (column) =>
              `<div><h4>${esc(column.project)}</h4>${rule(90 + card)}<ul>${column.cards
                .map(([owl, label]) => {
                  const state = states[card++]
                  return `<li>${owlImg(p, owl, 40)}<span>${esc(label)}<small>${mark(state)}${esc(board[state])}</small></span></li>`
                })
                .join('')}</ul></div>`
          )
          .join('\n        ')}
      </div>
      <div class="words"><h3>${esc(board.title)}</h3><p>${esc(board.text)}</p></div>
    </article>
    <article class="memory">
      <div class="page">
        <small>${esc(memory.old)}</small>
        <ul>${memory.chips.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>
        <small>${esc(memory.fresh)}</small>
        <p class="asked">${esc(memory.ask)}</p>
        <p class="kept">${memory.reply.map((part, i) => (i % 2 && part.trim() ? `<mark>${esc(part)}</mark>` : esc(part))).join('')}</p>
      </div>
      <div class="words"><h3>${esc(memory.title)}</h3><p>${esc(memory.text)}</p></div>
    </article>
    <article class="mini">
      <button class="clock" type="button" data-clock data-focus="${esc(mini.focus)}" data-paused="${esc(s.timerPaused)}" aria-label="${esc(s.timerLabel)}">
        <svg viewBox="0 0 260 280" aria-hidden="true">
          <path class="clock-body" d="M130 34C190 32 238 78 237 142C236 206 190 252 129 251C68 250 23 204 24 141C25 79 72 36 130 34Z"/>
          <path class="clock-line" d="M131 32C192 34 239 82 236 145C233 207 187 253 127 250C67 247 21 201 26 139C31 76 74 34 134 36M118 32L117 14Q130 8 143 14L142 32M206 62L220 48M62 240L46 264M198 240L214 264"/>
          <circle class="clock-arc" cx="130" cy="142" r="88" pathLength="100"/>
        </svg>
        <span><b data-time>${esc(mini.time)}</b><small data-mode>${esc(mini.focus)}</small></span>
      </button>
      <div class="words"><h3>${esc(mini.title)}</h3><p>${esc(mini.text)}</p>
        <p class="quote">“${esc(mini.ask)}”</p><p class="fine">${esc(s.timer)}</p></div>
    </article>
  </div>
</section>`
}

// Line-art devices for the wire, in `t.caps.fleet.names` order.
const DEVICES = [
  '<svg viewBox="0 0 150 130" aria-hidden="true"><path class="skin" d="M50 8Q75 4 101 8Q105 60 101 122Q74 127 50 122Q45 64 50 8Z"/><path d="M50 8Q75 4 101 8Q105 60 101 122Q74 127 50 122Q45 64 50 8ZM67 17Q76 15 85 17M58 34H88M58 46H78M62 104Q76 101 92 104"/></svg>',
  '<svg viewBox="0 0 150 130" aria-hidden="true"><path class="skin" d="M27 26Q75 21 124 26Q127 62 124 98Q74 102 26 98Q23 62 27 26ZM8 100Q75 105 142 100L137 112Q75 117 14 112Z"/><path d="M27 26Q75 21 124 26Q127 62 124 98Q74 102 26 98Q23 62 27 26ZM8 100Q75 105 142 100L137 112Q75 117 14 112ZM40 44H84M40 57H70M40 70H92"/></svg>',
  '<svg viewBox="0 0 150 130" aria-hidden="true"><path class="skin" d="M22 66Q75 60 129 66Q133 84 128 106Q75 111 23 106Q18 85 22 66Z"/><path d="M22 66Q75 60 129 66Q133 84 128 106Q75 111 23 106Q18 85 22 66ZM36 94H48M56 94H62M112 92a3 3 0 1 0 .1 0"/></svg>',
  '<svg viewBox="0 0 150 130" aria-hidden="true"><path class="skin" d="M34 12Q75 8 117 12Q120 66 117 120Q75 124 34 120Q30 66 34 12Z"/><path d="M34 12Q75 8 117 12Q120 66 117 120Q75 124 34 120Q30 66 34 12ZM33 47Q75 44 118 47M33 83Q75 80 118 83M46 30H78M46 65H78M46 101H78M102 29a2 2 0 1 0 .1 0M102 64a2 2 0 1 0 .1 0M102 100a2 2 0 1 0 .1 0"/></svg>'
]

function devices({ t }) {
  const c = t.caps.fleet
  const lines = [c.ask, c.plan, c.miniDone, c.serverDone]
  return `<section class="devices">
  <div class="words"><h2>${esc(c.title)}</h2><p>${esc(c.text)}</p></div>
  <div class="strung">
    ${wire(11)}
    <ol>${c.names.map((name, i) => `<li style="--i:${i}">${DEVICES[i]}<strong>${esc(name)}</strong><q>${esc(lines[i])}</q></li>`).join('')}</ol>
  </div>
  <ul class="ways">
    ${c.cards.map((card, i) => `<li>${rule(110 + i)}<h3>${esc(card.title)}</h3><p>${esc(card.text)}${card.channel ? ` <em>${esc(c.channel)}</em>` : ''}</p></li>`).join('\n    ')}
  </ul>
</section>`
}

function command({ t }, name, value) {
  return `<div class="cmd"><span>${esc(name)}</span><code>${esc(value)}</code><button type="button" data-copy="${esc(value)}" data-copied="${esc(t.start.copied)}"><span>${esc(t.start.copy)}</span></button></div>`
}

function trail(context) {
  const { t, p } = context
  const [install, agents, connect] = t.start.steps
  return `<section class="trail" id="start">
  <div class="words"><h2>${esc(t.start.title)}</h2><p>${esc(t.start.body)}</p></div>
  <ol>
    <li><h3>${esc(install.title)}</h3><p>${esc(install.text)}</p>${download(install.action)}
      <div class="cmds" id="linux">${install.linuxCommands.map((value, i) => command(context, i ? '' : install.linux, value)).join('')}</div></li>
    <li><h3>${esc(agents.title)}</h3><p>${esc(agents.text)}</p>
      <div class="cmds">${t.start.agents.map((agent) => command(context, agent.name, agent.command)).join('')}</div></li>
    <li><h3>${esc(connect.title)}</h3><p>${esc(connect.text)}</p>
      <p><a href="docs/quickstart/">${esc(t.start.moreLink)}</a><br><a href="docs/connect-agents/">${esc(t.start.agentsLink)}</a></p></li>
  </ol>
</section>
<section class="home" id="privacy">
  <img src="${p}assets/art/trio.webp" width="900" height="570" alt="" loading="lazy">
  <div>
    <h2>${esc(t.trust.title)}</h2>
    <dl>${t.trust.items.map((item) => `<div><dt>${esc(item.title)}</dt><dd>${esc(item.text)}</dd></div>`).join('')}</dl>
    <p class="fine">${esc(t.trust.caution)}</p>
  </div>
</section>`
}

function questions({ t }) {
  return `<section class="questions" id="faq">
  <h2>${esc(t.faq.title)}</h2>
  <div>${t.faq.items.map((item, i) => `<details${i === 0 ? ' open' : ''}><summary><h3>${esc(item.q)}</h3></summary><p>${esc(item.a)}</p>${rule(130 + i)}</details>`).join('\n    ')}</div>
</section>`
}

function goodnight({ t, p }) {
  const links = [
    ['docs/', t.footer.docsHome],
    ['changelog/', t.footer.changelog],
    ['support/', t.footer.support],
    ['privacy/', t.footer.privacy],
    [REPO_URL, 'GitHub'],
    [RELEASES_URL, t.footer.releases],
    [ISSUES_URL, t.footer.issues],
    [CONTRIBUTING_URL, t.footer.contributing],
    [LICENSE_URL, t.footer.license]
  ]
  return `<section class="goodnight">
  ${treeline(19)}
  <div class="goodnight-text">
    <h2>${esc(t.cta.title)}</h2>
    <p>${esc(t.cta.body)}</p>
    <div class="row">${download(t.cta.button)}<a class="quiet" href="#linux">${esc(t.cta.linux)}</a></div>
  </div>
  <img src="${p}assets/art/goodnight.webp" width="1672" height="941" alt="" loading="lazy">
</section>
<footer class="foot">
  <nav aria-label="${esc(t.footer.project)}">${links.map(([href, label]) => `<a href="${href}">${esc(label)}</a>`).join('')}</nav>
  <p>${esc(t.footer.legal)} ${esc(t.footer.madeBy)}</p>
</footer>`
}

export function renderHome({ t, locale, version }) {
  const p = locale.prefix
  const context = { t, s: HOME, locale, version, p }
  return `<!doctype html>
<html lang="${locale.htmlLang}">
${head(context)}
<body>
<a class="skip" href="#main">${esc(t.nav.skip)}</a>
<main id="main">
${cover(context)}
${pile(context)}
${night(context)}
${relief(context)}
${devices(context)}
${trail(context)}
${questions(context)}
${goodnight(context)}
</main>
<script src="${p}assets/home.js" defer></script>
</body>
</html>
`
}
