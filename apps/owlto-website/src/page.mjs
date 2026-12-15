import { esc, json } from './escape.mjs'
import { owlSvg } from './owl.mjs'
import {
  CONTRIBUTING_URL,
  DOWNLOAD_URL,
  ISSUES_URL,
  LICENSE_URL,
  LOCALES,
  localeUrl,
  RELEASES_URL,
  REPO_URL,
  SITE_URL
} from './site.mjs'

export const ICONS = {
  apple:
    '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9-.7 0-1.9-.8-3-.8-1.6 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.4 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2-1.1 2.8-2.3.9-1.3 1.2-2.5 1.3-2.6-.1 0-2.5-1-2.5-3.8zM14.1 5.8c.6-.8 1.1-1.9.9-3-.9 0-2.1.6-2.7 1.4-.6.7-1.1 1.8-1 2.9 1.1.1 2.2-.5 2.8-1.3z"/></svg>',
  github:
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.4-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.7 1a9.4 9.4 0 0 1 5 0c1.9-1.3 2.7-1 2.7-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.8V21c0 .3.2.6.7.5A10 10 0 0 0 12 2z"/></svg>',
  arrow:
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M5 12h14M13 6l6 6-6 6"/></svg>',
  up: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" d="M12 19V5M6 11l6-6 6 6"/></svg>',
  check:
    '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  sun: '<svg class="icon-sun" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><path stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3L7 7M17 17l1.7 1.7M18.7 5.3L17 7M7 17l-1.7 1.7"/></svg>',
  moon: '<svg class="icon-moon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>'
}

// Capability scenes in page order; ids are keys of `t.caps`.
const CAP_IDS = ['tiers', 'board', 'memory', 'mini']

function head({ t, locale, version }) {
  const url = localeUrl(locale)
  const p = locale.prefix
  const alternates = LOCALES.map(
    (l) => `<link rel="alternate" hreflang="${l.htmlLang}" href="${localeUrl(l)}">`
  ).join('\n')
  const ogAlternates = LOCALES.filter((l) => l !== locale)
    .map((l) => `<meta property="og:locale:alternate" content="${l.ogLocale}">`)
    .join('\n')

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
    inLanguage: ['en', 'zh-Hans'],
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
${alternates}
<link rel="alternate" hreflang="x-default" href="${localeUrl(LOCALES[0])}">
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
${ogAlternates}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(t.meta.title)}">
<meta name="twitter:description" content="${esc(t.meta.description)}">
<meta name="twitter:image" content="${SITE_URL}/assets/og.png">
<meta name="theme-color" content="#FFF9EC" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1F2A44" media="(prefers-color-scheme: dark)">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="${p}assets/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${p}assets/logo.png">
<link rel="manifest" href="${p}site.webmanifest">
<link rel="alternate" type="text/plain" href="${p}llms.txt" title="llms.txt">
<script>(function(){try{var s=localStorage.getItem('owlto-theme');var d=s?s==='dark':matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.dataset.theme=d?'dark':'light'}catch(e){}document.documentElement.classList.add('js')})()</script>
<link rel="stylesheet" href="${p}assets/styles.css">
<script type="application/ld+json">${json({ '@context': 'https://schema.org', '@graph': graph })}</script>
</head>`
}

// Shared header. `home` is the relative path from the current page to its
// locale's home page ('' on the home page itself); `otherHref` points at the
// same page in the other locale; `current` marks the active top-level link.
export function nav({ t, locale, home = '', otherHref, current = null, prefix }) {
  const p = prefix ?? locale.prefix
  const other = LOCALES.find((l) => l !== locale)
  const otherLink = otherHref ?? (`${p}${other.path}` || './')
  const links = [
    [`${home}#how`, t.nav.how, null],
    [`${home}#features`, t.nav.features, null],
    [`${home}docs/`, t.nav.docs, 'docs'],
    [`${home}changelog/`, t.nav.changelog, 'changelog'],
    [`${home}#faq`, t.nav.faq, null]
  ]
  return `<a class="skip" href="#main">${esc(t.nav.skip)}</a>
<div class="progress" aria-hidden="true"><i></i></div>
<header class="nav" data-nav>
  <a class="brand" href="${home || '#top'}" aria-label="Owlto">
    <img src="${p}assets/logos/trio-white.svg" width="36" height="36" alt="">
    <span>Owlto</span>
  </a>
  <nav class="nav-links" aria-label="${esc(t.nav.menu)}">
    ${links.map(([href, label, id]) => `<a href="${href}"${id && id === current ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join('\n    ')}
  </nav>
  <div class="nav-actions">
    <a class="nav-lang" href="${otherLink}" hreflang="${other.htmlLang}" lang="${other.htmlLang}" aria-label="${esc(t.nav.language)}: ${esc(other.label)}">${other.code === 'zh' ? '中文' : 'EN'}</a>
    <button class="nav-icon" type="button" data-theme-toggle aria-label="${esc(t.nav.theme)}">${ICONS.sun}${ICONS.moon}</button>
    <a class="nav-icon nav-gh" href="${REPO_URL}" rel="noopener" aria-label="${esc(t.nav.github)}">${ICONS.github}</a>
    <a class="btn btn-sm" href="${DOWNLOAD_URL}" rel="noopener">${esc(t.nav.download)}</a>
  </div>
</header>`
}

function hero({ t }) {
  const flock = [
    ['user', 0.78, 300],
    ['claude-code', 0.86, 315],
    ['router', 1, 335],
    ['codex', 0.86, 315],
    ['cursor', 0.78, 300]
  ]
  const [lineA, lineB] = t.hero.title
  // The headline is English on every locale, so mark it as such for fonts and screen readers.
  return `<section class="hero" id="top">
  <div class="sky" aria-hidden="true"><i class="moon"></i><i class="stars"></i><i class="stars stars-b"></i></div>
  <div class="hero-copy">
    <p class="kicker rise" style="--i:0">${esc(t.hero.kicker)}</p>
    <h1 class="hero-title" lang="en">
      <span class="rise" style="--i:1">${esc(lineA)} <mark class="flip"><span class="flip-a">Owlto</span> <span class="flip-b">${esc(t.hero.auto)}</span></mark></span>
      <span class="rise" style="--i:2">${esc(lineB)}</span>
    </h1>
    <p class="hero-sub rise" style="--i:3">${esc(t.hero.sub)}</p>
    <div class="hero-cta rise" style="--i:4">
      <a class="btn btn-lg" href="${DOWNLOAD_URL}" rel="noopener">${ICONS.apple}<span>${esc(t.hero.cta)}</span></a>
      <a class="btn btn-lg btn-ghost" href="#how"><span>${esc(t.hero.secondary)}</span>${ICONS.arrow}</a>
    </div>
    <p class="hero-note rise" style="--i:5">${esc(t.hero.ctaNote)} · <a href="#linux">${esc(t.hero.linux)}</a></p>
  </div>
  <div class="flock" data-hoots="${esc(json(t.hero.hoots))}">
    ${flock
      .map(
        ([id, scale, height], index) =>
          `<button class="owl" type="button" style="--s:${scale};--i:${index}" aria-label="${esc(t.hero.owlLabels[id])}" data-owl>${owlSvg(id, height)}</button>`
      )
      .join('\n    ')}
  </div>
  <p class="flock-hint" aria-hidden="true">${esc(t.hero.hint)}</p>
</section>`
}

// Nine terminals across services: the "before" picture. Decorative.
const TERMINALS = [
  [
    'claude · api-server',
    ['$ claude', '● Writing 0042_invites.sql', '● pnpm db:migrate', '  allow? (y/n)']
  ],
  [
    'codex · web-app',
    ['$ codex', '› Editing InviteDialog.tsx', '› waiting for POST /invites', '  no contract yet']
  ],
  [
    'cursor-agent · mobile-app',
    ['$ cursor-agent', '~ Editing InviteScreen.tsx', '~ Running the iOS build', '  ...']
  ],
  [
    'claude · docs-site',
    ['$ claude', '● Writing docs/invites.md', '● Which fields are required?', '  >']
  ],
  [
    'codex · billing-api',
    ['$ codex', '› Editing payments.ts', '› CONFLICT currency.ts', '  both modified']
  ],
  [
    'cursor-agent · design-system',
    ['$ cursor-agent', '~ Running build:tokens', '~ 212 usages to migrate', '  usage limit reached']
  ],
  [
    'claude · infra',
    ['$ claude', '● Diffing staging and prod', '● Reading deploy.yml', '  no drift']
  ],
  [
    'codex · web-app (2)',
    ['$ codex', '› Running playwright', '› 2 failed, 4 passed', '  retrying ...']
  ],
  [
    'zsh · ~/code',
    ['$ git worktree list', '  api-server   invites', '  web-app      invites-ui', '$ _']
  ]
]

function chaos({ t, locale }) {
  const p = locale.prefix
  return `<section class="chaos" id="problem" data-chaos>
  <div class="chaos-sticky">
    <div class="chaos-copy">
      <p class="kicker">${esc(t.chaos.kicker)}</p>
      <h2>${t.chaos.title.map((line) => `<span>${esc(line)}</span>`).join(' ')}</h2>
      <p>${esc(t.chaos.body)}</p>
    </div>
    <div class="chaos-stage" aria-hidden="true">
      ${TERMINALS.map(
        ([title, lines], index) => `<div class="term term-${index}">
        <div class="term-bar"><i></i><i></i><i></i><span>${esc(title)}</span></div>
        <pre>${lines.map(esc).join('\n')}</pre>
        ${index < t.chaos.alerts.length ? `<b class="term-alert">${esc(t.chaos.alerts[index])}</b>` : ''}
      </div>`
      ).join('\n      ')}
      <div class="unified">
        <p class="unified-you">${esc(t.chaos.you)}</p>
        <p class="unified-router"><img src="${p}assets/owls/working/router.svg" width="44" height="44" alt="" loading="lazy"><span>${esc(t.chaos.router)}</span></p>
        <strong>${esc(t.chaos.after)}</strong>
      </div>
    </div>
  </div>
</section>`
}

// Projects of a scenario in first-appearance order, each with a stable color slot.
const projectsOf = (scenario) => [...new Set(scenario.workers.map((worker) => worker.project))]

function scene({ t, scenario, index, p }) {
  const projects = projectsOf(scenario)
  const workers = scenario.workers
    .map(
      (
        worker
      ) => `<article class="wk" data-wave="${worker.wave}" data-project="${esc(worker.project)}" data-log="${esc(json(worker.log))}">
            <img src="${p}assets/owls/working/${worker.owl}.svg" width="36" height="36" alt="" loading="lazy">
            <div class="wk-body"><b>${esc(worker.task)}</b><span><i class="dot dot-${projects.indexOf(worker.project)}"></i>${esc(worker.project)} · ${esc(worker.name)}</span><code>${esc(worker.log.at(-1))}</code></div>
            <span class="wk-state" data-queued="${esc(t.demo.queued)}" data-working="${esc(t.demo.working)}" data-done="${esc(t.demo.done)}">${esc(t.demo.done)}</span>
          </article>`
    )
    .join('\n          ')
  const routerSays = (step, text, extra = '') => `<div class="msg msg-router" data-step="${step}">
          <img src="${p}assets/owls/router.svg" width="36" height="36" alt="" loading="lazy">
          <div><b>Router</b><p>${esc(text)}</p>${extra}</div>
        </div>`
  return `<div class="scene" data-scene="${index}"${index === 0 ? '' : ' hidden'}>
        <div class="msg msg-user" data-step="user"><p>${esc(scenario.prompt)}</p></div>
        ${routerSays('plan', scenario.plan)}
        <div class="workers" data-step="workers">
          ${workers}
        </div>
        <div class="approval is-approved" data-step="approval">
          <b>${esc(t.demo.approvalTitle)}</b>
          <p>${esc(scenario.approval.who)} → <code>${esc(scenario.approval.command)}</code></p>
          <button class="btn btn-sm" type="button" data-approve data-label="${esc(t.demo.approve)}" data-done="${esc(t.demo.approved)}">${ICONS.check}<span>${esc(t.demo.approved)}</span></button>
        </div>
        ${routerSays('handoff', scenario.handoff)}
        ${routerSays(
          'report',
          scenario.report,
          `<ul class="stats">${scenario.stats.map((stat) => `<li>${esc(stat)}</li>`).join('')}</ul>`
        )}
      </div>`
}

function sidebar({ t, scenario, index }) {
  return `<ul class="side-list" data-side="${index}"${index === 0 ? '' : ' hidden'}>
          ${projectsOf(scenario)
            .map(
              (project, slot) =>
                `<li data-project="${esc(project)}"><i class="dot dot-${slot}"></i><span>${esc(project)}</span><em data-idle="–" data-working="${esc(t.demo.working)}" data-done="${esc(t.demo.done)}">${esc(t.demo.done)}</em></li>`
            )
            .join('\n          ')}
        </ul>`
}

function demo({ t, locale }) {
  const p = locale.prefix
  const scenarios = t.demo.scenarios
  return `<section class="section demo-section" id="how">
  <div class="section-head reveal">
    <p class="kicker">${esc(t.demo.kicker)}</p>
    <h2>${esc(t.demo.title)}</h2>
    <p>${esc(t.demo.body)}</p>
  </div>
  <div class="demo reveal" data-demo>
    <div class="demo-chips" role="group" aria-label="${esc(t.demo.try)}">
      <span>${esc(t.demo.try)}</span>
      ${scenarios
        .map(
          (scenario, index) =>
            `<button class="chip${index === 0 ? ' is-active' : ''}" type="button" data-play="${index}" data-prompt="${esc(scenario.prompt)}" aria-pressed="${index === 0}">${esc(scenario.chip)}</button>`
        )
        .join('\n      ')}
    </div>
    <div class="app">
      <div class="app-bar"><i></i><i></i><i></i><span class="app-title">Owlto</span><span class="app-count"><b data-demo-count>0</b> ${esc(t.demo.owlsWorking)}</span></div>
      <div class="app-body">
        <aside class="app-side" aria-label="${esc(t.demo.projects)}">
          <p>${esc(t.demo.projects)}</p>
          ${scenarios.map((scenario, index) => sidebar({ t, scenario, index })).join('\n          ')}
        </aside>
        <div class="app-main">
          <div class="app-chat" data-demo-log>
      ${scenarios.map((scenario, index) => scene({ t, scenario, index, p })).join('\n      ')}
          </div>
          <div class="app-composer">
            <span class="app-input" data-demo-input data-placeholder="${esc(t.demo.placeholder)}">${esc(t.demo.placeholder)}</span>
            <button class="app-send" type="button" data-replay aria-label="${esc(t.demo.replay)}">${ICONS.up}</button>
          </div>
        </div>
      </div>
    </div>
    <p class="demo-note">${esc(t.demo.note)}</p>
  </div>
  <ol class="steps">
    ${t.demo.steps
      .map(
        (step, index) =>
          `<li class="reveal" style="--i:${index}"><span class="step-n">${index + 1}</span><h3>${esc(step.title)}</h3><p>${esc(step.text)}</p></li>`
      )
      .join('\n    ')}
  </ol>
</section>`
}

// Step classes a capability scene starts with: its finished picture, which is
// what shows without JavaScript and with reduced motion.
const allSteps = (count) => Array.from({ length: count }, (_, index) => `s${index + 1}`).join(' ')

function capTiers({ c, p }) {
  const levels = [3, 2, 1]
  const target = [0, 1, 3]
  return `<div class="tiers">
        <div class="tiers-tasks">
          <p class="stage-cap"><img src="${p}assets/owls/router.svg" width="26" height="26" alt="" loading="lazy">${esc(c.inbox)}</p>
          ${c.tasks.map((task, index) => `<div class="ttask ttask-${index + 1}"><b>${esc(task)}</b><span class="lv lv-${levels[index]}"><i></i><i></i><i></i></span></div>`).join('\n          ')}
        </div>
        <div class="tiers-axis"><span>${esc(c.hard)}</span><i></i><span>${esc(c.easy)}</span></div>
        <ol class="tiers-ladder">
          ${c.rungs
            .map((rung, index) => {
              const task = target.indexOf(index)
              return `<li class="rung${task < 0 ? '' : ` rung-t${task + 1}`}"><span class="rung-n">${index + 1}</span><img src="${p}assets/owls/${rung.owl}.svg" width="30" height="30" alt="" loading="lazy"><div><b>${esc(rung.agent)}</b><span>${esc(rung.model)}</span></div>${task < 0 ? '' : `<em>${esc(c.tasks[task])}</em>`}</li>`
            })
            .join('\n          ')}
        </ol>
      </div>`
}

function capBoard({ c, p }) {
  let n = 0
  return `<div class="board">
        <div class="board-cols">
          ${c.columns
            .map(
              (
                column,
                slot
              ) => `<div class="board-col"><p><i class="dot dot-${slot}"></i>${esc(column.project)}</p>
            ${column.cards
              .map(([owl, task]) => {
                n += 1
                return `<div class="bcard bcard-${n}"><img src="${p}assets/owls/working/${owl}.svg" width="28" height="28" alt="" loading="lazy"><b>${esc(task)}</b><span class="pill" data-working="${esc(c.working)}" data-waiting="${esc(c.waiting)}" data-done="${esc(c.done)}"></span></div>`
              })
              .join('\n            ')}
          </div>`
            )
            .join('\n          ')}
        </div>
        <div class="board-ask"><span>${esc(c.ask)}</span><code>${esc(c.command)}</code><b>${ICONS.check}<span>${esc(c.approve)}</span></b></div>
        <p class="board-sum">${ICONS.check}<span>${esc(c.summary)}</span></p>
      </div>`
}

function capMemory({ c, p }) {
  return `<div class="mem">
        <div class="mem-old"><p class="stage-cap">${esc(c.old)}</p>${c.lines.map((line) => `<p class="mline">${esc(line)}</p>`).join('')}</div>
        <div class="mem-owl"><img src="${p}assets/owls/dreaming.svg" width="64" height="64" alt="" loading="lazy"><span>${esc(c.sorting)}</span></div>
        <ul class="mem-chips">${c.chips.map((chip, index) => `<li style="--i:${index}">${esc(chip)}</li>`).join('')}</ul>
        <div class="mem-new"><p class="stage-cap">${esc(c.fresh)}</p>
          <p class="bub-user">${esc(c.ask)}</p>
          <p class="bub-router"><img src="${p}assets/owls/router.svg" width="30" height="30" alt="" loading="lazy"><span>${c.reply.map((part, index) => (index % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('')}</span></p>
        </div>
      </div>`
}

function capMini({ c, p }) {
  return `<div class="mini">
        <div class="mini-chat">
          <p class="bub-user">${esc(c.ask)}</p>
          <div class="mini-build"><img src="${p}assets/owls/working/claude-code.svg" width="34" height="34" alt="" loading="lazy"><div><b>${esc(c.building)}</b><i><u></u></i></div></div>
          <p class="bub-router"><img src="${p}assets/owls/router.svg" width="30" height="30" alt="" loading="lazy"><span>${esc(c.ready)}</span></p>
          <div class="mini-keys"><kbd>⌥</kbd><kbd>Space</kbd></div>
        </div>
        <div class="mini-panel">
          <div class="mini-url"><i></i><i></i><i></i><span>${esc(c.app)}</span></div>
          <div class="mini-ring"><b>${esc(c.time)}</b><span>${esc(c.focus)}</span></div>
          <div class="mini-btns">${c.buttons.map((label) => `<span>${esc(label)}</span>`).join('')}</div>
        </div>
      </div>`
}

// Scene id -> [number of steps, renderer], in page order.
const CAP_SCENES = {
  tiers: [6, capTiers],
  board: [6, capBoard],
  memory: [5, capMemory],
  mini: [5, capMini]
}

// What Owlto itself adds, one looping scene per capability. app.js steps each
// scene through s1..sN while it is on screen.
function capabilities({ t, locale }) {
  const c = t.caps
  const p = locale.prefix
  const rows = CAP_IDS.map((id) => {
    const [steps, render] = CAP_SCENES[id]
    const item = c[id]
    return `<li class="highlight cap cap-${id} reveal ${allSteps(steps)}" data-cap="${steps}">
      <div class="highlight-copy">
        <p class="highlight-label">${esc(item.label)}${item.beta ? `<span class="beta">${esc(c.beta)}</span>` : ''}</p>
        <h3>${esc(item.title)}</h3>
        <p>${esc(item.text)}</p>
      </div>
      <div class="cap-stage" aria-hidden="true">
      ${render({ c: item, p })}
      </div>
    </li>`
  }).join('\n    ')
  return `<section class="section caps-section" id="features">
  <div class="section-head reveal">
    <p class="kicker">${esc(c.kicker)}</p>
    <h2>${esc(c.title)}</h2>
  </div>
  <ol class="highlights">
    ${rows}
  </ol>
</section>`
}

// Devices: one wide scene of four devices passing one request around (asked
// on the phone, split up by the MacBook's Router, run by the Mac mini and the
// server, answered back), then one card per way of using more than one device.
function fleet({ t, locale }) {
  const c = t.caps.fleet
  const p = locale.prefix
  const router = (size) =>
    `<img src="${p}assets/owls/router.svg" width="${size}" height="${size}" alt="" loading="lazy">`
  const [phone, book, mini, server] = c.names.map(
    (name) => `<span class="fd-name">${esc(name)}</span>`
  )
  const say = (run, done) =>
    `<p class="fleet-say">${router(26)}<span class="say-run">${esc(run)}</span><span class="say-done">${esc(done)}</span></p>`
  return `<section class="section fleet-section" id="devices">
  <div class="section-head reveal">
    <p class="kicker">${esc(c.kicker)}</p>
    <h2>${esc(c.title)}</h2>
    <p>${esc(c.text)}</p>
  </div>
  <div class="cap cap-stage fleet reveal ${allSteps(6)}" data-cap="6" aria-hidden="true">
    <div class="fd fd-phone">
      <div class="dev dev-phone"><i class="phone-island"></i>
        <p class="bub-user">${esc(c.ask)}</p>
        <p class="bub-router fleet-report"><span>${esc(c.report)}</span></p>
      </div>
      ${phone}
    </div>
    <div class="fd fd-book">
      <div class="dev dev-mac">
        <div class="mini-url"><i></i><i></i><i></i><span>Owlto</span></div>
        <div class="dev-thread">
          <p class="bub-user">${esc(c.ask)}</p>
          <p class="bub-router fleet-plan">${router(26)}<span>${esc(c.plan)}</span></p>
          <p class="bub-router fleet-report">${router(26)}<span>${esc(c.report)}</span></p>
        </div>
      </div>
      <i class="book-base"></i>
      ${book}
    </div>
    <div class="fd fd-mini">
      ${say(c.miniRun, c.miniDone)}
      <div class="box-mini"><i></i></div>
      ${mini}
    </div>
    <div class="fd fd-server">
      ${say(c.serverRun, c.serverDone)}
      <div class="box-server"><code>$ owlto serve</code><i></i><i></i><i></i></div>
      ${server}
    </div>
    <div class="bus"><i></i><i></i><i></i><i></i><b></b></div>
  </div>
  <ul class="fleet-cards">
    ${c.cards
      .map(
        (card, index) =>
          `<li class="reveal" style="--i:${index}"><h3>${esc(card.title)}${card.channel ? `<span class="beta">${esc(c.channel)}</span>` : ''}</h3><p>${esc(card.text)}</p></li>`
      )
      .join('\n    ')}
  </ul>
</section>`
}

function start({ t }) {
  const [install, agents, connect] = t.start.steps
  const commands = t.start.agents
    .map(
      (agent) => `<div class="cmd">
          <span class="cmd-name">${esc(agent.name)}</span>
          <code>${esc(agent.command)}</code>
          <button class="cmd-copy" type="button" data-copy="${esc(agent.command)}" data-copied="${esc(t.start.copied)}"><span>${esc(t.start.copy)}</span></button>
        </div>`
    )
    .join('\n        ')
  return `<section class="section start-section" id="start">
  <div class="section-head reveal">
    <p class="kicker">${esc(t.start.kicker)}</p>
    <h2>${esc(t.start.title)}</h2>
    <p>${esc(t.start.body)}</p>
  </div>
  <ol class="start-steps">
    <li class="reveal"><span class="step-n">1</span><div><h3>${esc(install.title)}</h3><p>${esc(install.text)}</p>
      <a class="btn btn-sm" href="${DOWNLOAD_URL}" rel="noopener">${ICONS.apple}<span>${esc(install.action)}</span></a>
      <div class="cmds" id="linux">
        ${install.linuxCommands.map((command, index) => `<div class="cmd"><span class="cmd-name">${index === 0 ? esc(install.linux) : ''}</span><code>${esc(command)}</code><button class="cmd-copy" type="button" data-copy="${esc(command)}" data-copied="${esc(t.start.copied)}"><span>${esc(t.start.copy)}</span></button></div>`).join('\n        ')}
      </div></div></li>
    <li class="reveal"><span class="step-n">2</span><div><h3>${esc(agents.title)}</h3><p>${esc(agents.text)}</p>
      <div class="cmds">
        ${commands}
      </div></div></li>
    <li class="reveal"><span class="step-n">3</span><div><h3>${esc(connect.title)}</h3><p>${esc(connect.text)}</p></div></li>
  </ol>
  <p class="start-more reveal">${esc(t.start.more)} <a href="docs/quickstart/">${esc(t.start.moreLink)}</a> · <a href="docs/connect-agents/">${esc(t.start.agentsLink)}</a></p>
</section>`
}

function trust({ t }) {
  return `<section class="section trust-section" id="privacy">
  <div class="section-head reveal">
    <p class="kicker">${esc(t.trust.kicker)}</p>
    <h2>${esc(t.trust.title)}</h2>
  </div>
  <ul class="trust-grid">
    ${t.trust.items
      .map(
        (item, index) =>
          `<li class="reveal" style="--i:${index}"><h3>${esc(item.title)}</h3><p>${esc(item.text)}</p></li>`
      )
      .join('\n    ')}
  </ul>
  <p class="caution reveal">${esc(t.trust.caution)}</p>
</section>`
}

function faq({ t }) {
  return `<section class="section faq-section" id="faq">
  <div class="section-head reveal">
    <p class="kicker">${esc(t.faq.kicker)}</p>
    <h2>${esc(t.faq.title)}</h2>
  </div>
  <div class="faq-list">
    ${t.faq.items
      .map(
        (item, index) =>
          `<details class="reveal"${index === 0 ? ' open' : ''}><summary><h3>${esc(item.q)}</h3><i aria-hidden="true"></i></summary><p>${esc(item.a)}</p></details>`
      )
      .join('\n    ')}
  </div>
</section>`
}

function closing({ t, locale }) {
  const p = locale.prefix
  return `<section class="cta-section">
  <div class="cta reveal">
    <div class="cta-logos" aria-hidden="true">
      <img src="${p}assets/logos/duo-cream.svg" width="96" height="96" alt="" loading="lazy">
      <img src="${p}assets/logos/trio-night.svg" width="120" height="120" alt="" loading="lazy">
      <img src="${p}assets/logos/lean-white.svg" width="96" height="96" alt="" loading="lazy">
    </div>
    <h2>${esc(t.cta.title)}</h2>
    <p>${esc(t.cta.body)}</p>
    <div class="hero-cta">
      <a class="btn btn-lg" href="${DOWNLOAD_URL}" rel="noopener">${ICONS.apple}<span>${esc(t.cta.button)}</span></a>
      <a class="btn btn-lg btn-ghost" href="${REPO_URL}" rel="noopener">${ICONS.github}<span>${esc(t.cta.star)}</span></a>
    </div>
    <p class="hero-note">${esc(t.hero.ctaNote)} · <a href="#linux">${esc(t.cta.linux)}</a></p>
  </div>
</section>`
}

export function footer({ t, locale, home = '', otherHref, docs, prefix }) {
  const p = prefix ?? locale.prefix
  const other = LOCALES.find((l) => l !== locale)
  const docLinks = docs
    .filter((doc) => doc.footer)
    .map((doc) => `<a href="${home}${doc.route}">${esc(doc.navTitle)}</a>`)
    .join('\n    ')
  return `<footer class="footer">
  <div class="footer-brand">
    <a class="brand" href="${home || '#top'}"><img src="${p}assets/logos/trio-white.svg" width="36" height="36" alt=""><span>Owlto</span></a>
    <p>${esc(t.footer.tagline)}</p>
  </div>
  <nav aria-label="${esc(t.footer.product)}">
    <h2>${esc(t.footer.product)}</h2>
    <a href="${home}#how">${esc(t.nav.how)}</a>
    <a href="${home}#features">${esc(t.nav.features)}</a>
    <a href="${home}#start">${esc(t.nav.start)}</a>
    <a href="${home}#faq">${esc(t.nav.faq)}</a>
  </nav>
  <nav aria-label="${esc(t.footer.docs)}">
    <h2>${esc(t.footer.docs)}</h2>
    <a href="${home}docs/">${esc(t.footer.docsHome)}</a>
    ${docLinks}
  </nav>
  <nav aria-label="${esc(t.footer.project)}">
    <h2>${esc(t.footer.project)}</h2>
    <a href="${REPO_URL}" rel="noopener">GitHub</a>
    <a href="${RELEASES_URL}" rel="noopener">${esc(t.footer.releases)}</a>
    <a href="${home}changelog/">${esc(t.footer.changelog)}</a>
    <a href="${ISSUES_URL}" rel="noopener">${esc(t.footer.issues)}</a>
    <a href="${home}support/">${esc(t.footer.support)}</a>
    <a href="${home}privacy/">${esc(t.footer.privacy)}</a>
    <a href="${CONTRIBUTING_URL}" rel="noopener">${esc(t.footer.contributing)}</a>
    <a href="${LICENSE_URL}" rel="noopener">${esc(t.footer.license)}</a>
    <a href="${otherHref ?? (`${p}${other.path}` || './')}" hreflang="${other.htmlLang}" lang="${other.htmlLang}">${esc(other.label)}</a>
  </nav>
  <p class="footer-legal">${esc(t.footer.legal)} ${esc(t.footer.madeBy)}</p>
</footer>`
}

export function renderPage(context) {
  const { locale } = context
  return `<!doctype html>
<html lang="${locale.htmlLang}">
${head(context)}
<body>
${nav({ ...context, home: '' })}
<main id="main">
${hero(context)}
${chaos(context)}
${demo(context)}
${capabilities(context)}
${fleet(context)}
${start(context)}
${trust(context)}
${faq(context)}
${closing(context)}
</main>
${footer({ ...context, home: '' })}
<script src="${locale.prefix}assets/app.js" defer></script>
</body>
</html>
`
}
