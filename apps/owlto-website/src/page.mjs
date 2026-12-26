// The header and footer shared by the docs, changelog, and legal pages. The home
// page has its own, in home.mjs.
import { esc } from './escape.mjs'
import {
  CONTRIBUTING_URL,
  DOWNLOAD_URL,
  ISSUES_URL,
  LICENSE_URL,
  RELEASES_URL,
  REPO_URL
} from './site.mjs'

export const ICONS = {
  apple:
    '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9-.7 0-1.9-.8-3-.8-1.6 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.4 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2-1.1 2.8-2.3.9-1.3 1.2-2.5 1.3-2.6-.1 0-2.5-1-2.5-3.8zM14.1 5.8c.6-.8 1.1-1.9.9-3-.9 0-2.1.6-2.7 1.4-.6.7-1.1 1.8-1 2.9 1.1.1 2.2-.5 2.8-1.3z"/></svg>',
  github:
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.4-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.7 1a9.4 9.4 0 0 1 5 0c1.9-1.3 2.7-1 2.7-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.8V21c0 .3.2.6.7.5A10 10 0 0 0 12 2z"/></svg>',
  sun: '<svg class="icon-sun" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><path stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3L7 7M17 17l1.7 1.7M18.7 5.3L17 7M7 17l-1.7 1.7"/></svg>',
  moon: '<svg class="icon-moon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>'
}

// Shared header. `home` is the relative path from the current page to the home page
// ('' on the home page itself); `current` marks the active top-level link.
export function nav({ t, locale, home = '', current = null, prefix }) {
  const p = prefix ?? locale.prefix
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
    <img src="${p}assets/logos/peek.webp" width="36" height="36" alt="">
    <span>Owlto</span>
  </a>
  <nav class="nav-links" aria-label="${esc(t.nav.menu)}">
    ${links.map(([href, label, id]) => `<a href="${href}"${id && id === current ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join('\n    ')}
  </nav>
  <div class="nav-actions">
    <button class="nav-icon" type="button" data-theme-toggle aria-label="${esc(t.nav.theme)}">${ICONS.sun}${ICONS.moon}</button>
    <a class="nav-icon nav-gh" href="${REPO_URL}" rel="noopener" aria-label="${esc(t.nav.github)}">${ICONS.github}</a>
    <a class="btn btn-sm" href="${DOWNLOAD_URL}" rel="noopener">${esc(t.nav.download)}</a>
  </div>
</header>`
}

export function footer({ t, locale, home = '', docs, prefix }) {
  const p = prefix ?? locale.prefix
  const docLinks = docs
    .filter((doc) => doc.footer)
    .map((doc) => `<a href="${home}${doc.route}">${esc(doc.navTitle)}</a>`)
    .join('\n    ')
  return `<footer class="footer">
  <div class="footer-brand">
    <a class="brand" href="${home || '#top'}"><img src="${p}assets/logos/flip.webp" width="36" height="36" alt=""><span>Owlto</span></a>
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
  </nav>
  <p class="footer-legal">${esc(t.footer.legal)} ${esc(t.footer.madeBy)}</p>
</footer>`
}
