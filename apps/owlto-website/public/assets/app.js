// Docs, changelog, and legal page interactions; the home page has
// home.js. No dependencies; every effect degrades to the static, fully rendered page
// when scripting or motion is unavailable.

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
const root = document.documentElement
const $ = (selector, scope = document) => scope.querySelector(selector)
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)]

// Runs `update` at most once per animation frame.
function framed(update) {
  let queued = false
  return (...args) => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      update(...args)
    })
  }
}

function initTheme() {
  const toggle = $('[data-theme-toggle]')
  if (!toggle) return
  toggle.addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark'
    const apply = () => {
      root.dataset.theme = next
      try {
        localStorage.setItem('owlto-theme', next)
      } catch {
        // Storage can be blocked; the theme still applies for this visit.
      }
    }
    if (reducedMotion || !document.startViewTransition) {
      apply()
      return
    }
    const box = toggle.getBoundingClientRect()
    root.style.setProperty('--tx', `${box.left + box.width / 2}px`)
    root.style.setProperty('--ty', `${box.top + box.height / 2}px`)
    document.startViewTransition(apply)
  })
}

function initScrollChrome() {
  const nav = $('[data-nav]')
  const update = framed(() => {
    const max = root.scrollHeight - innerHeight
    root.style.setProperty('--scroll', max > 0 ? (scrollY / max).toFixed(4) : '0')
    nav?.classList.toggle('is-stuck', scrollY > 24)
  })
  addEventListener('scroll', update, { passive: true })
  addEventListener('resize', update)
  update()
}

function initCopy() {
  for (const button of $$('[data-copy]')) {
    const label = $('span', button)
    const idle = label.textContent
    let timer
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.copy)
      } catch {
        return
      }
      button.classList.add('is-copied')
      label.textContent = button.dataset.copied
      clearTimeout(timer)
      timer = setTimeout(() => {
        button.classList.remove('is-copied')
        label.textContent = idle
      }, 1600)
    })
  }
}

// Docs: the page list starts open so it works without scripting; on narrow
// screens fold it away so the article comes first.
function initDocsMenu() {
  const menu = $('.docs-menu')
  if (menu && matchMedia('(max-width: 1000px)').matches) menu.open = false
}

initTheme()
initDocsMenu()
initScrollChrome()
initCopy()
