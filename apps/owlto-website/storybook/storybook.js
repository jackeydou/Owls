// The storybook page's three moments: owls that watch the pointer, the night in
// the tree, and a focus timer that runs. Without scripting the page shows the
// finished night.
const still = matchMedia('(prefers-reduced-motion: reduce)').matches
const $ = (selector, scope = document) => scope.querySelector(selector)
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)]

function initEyes() {
  const owls = $$('.sitter .owl-svg')
  if (still || !matchMedia('(pointer: fine)').matches) return
  let queued = false
  addEventListener('pointermove', ({ clientX, clientY }) => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      for (const owl of owls) {
        const box = owl.getBoundingClientRect()
        const dx = clientX - (box.left + box.width / 2)
        const dy = clientY - (box.top + box.height / 2)
        const reach = Math.min(12, Math.hypot(dx, dy) / 12) / (Math.hypot(dx, dy) || 1)
        owl.style.setProperty('--gx', (dx * reach).toFixed(1))
        owl.style.setProperty('--gy', (dy * reach).toFixed(1))
      }
    })
  })
}

function initPile() {
  const pile = $('[data-pile]')
  const button = $('[data-hand-over]', pile)
  button.addEventListener('click', () => {
    const handed = pile.classList.toggle('is-handed')
    button.setAttribute('aria-pressed', String(handed))
    $('span', button).textContent = handed ? button.dataset.on : button.dataset.off
  })
}

function initNight() {
  const night = $('[data-night]')
  const { scenarios, text, owls } = JSON.parse($('[data-night-data]', night).textContent)
  const perches = $$('[data-perch]', night)
  const asks = $$('[data-ask]', night)
  const says = Object.fromEntries($$('[data-say]', night).map((el) => [el.dataset.say, el]))
  // Each run owns a token; a newer run makes the older one stop at its next step.
  let run = 0
  let onApprove = null

  const say = (name, content) => {
    const el = says[name]
    if (name === 'approval') $('code', el).textContent = content
    else {
      const label = $('b', el)
      el.replaceChildren(label, content)
    }
    el.hidden = false
    el.classList.remove('is-new')
    void el.offsetWidth
    el.classList.add('is-new')
  }
  const report = (scenario) => {
    say('report', scenario.report)
    const stats = document.createElement('small')
    stats.textContent = scenario.stats.join(' · ')
    says.report.append(stats)
  }
  const set = (perch, state, log) => {
    perch.dataset.state = state
    $('[data-log]', perch).textContent = log
  }

  // One button in the conversation, and on small screens one beside the owl that asks.
  for (const button of $$('[data-approve]', night)) {
    button.addEventListener('click', () => onApprove?.())
  }

  async function play(index) {
    const token = ++run
    const scenario = scenarios[index]
    const live = () => token === run
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    onApprove = null
    asks.forEach((ask, i) => {
      ask.setAttribute('aria-pressed', String(i === index))
    })
    for (const el of Object.values(says)) el.hidden = true
    scenario.workers.forEach((worker, i) => {
      const perch = perches[i]
      $('img', perch).src = `${owls}${worker.owl}.webp`
      $('[data-task]', perch).textContent = worker.task
      $('[data-who]', perch).textContent = `${worker.name} · ${worker.project}`
      set(perch, still ? 'done' : 'away', still ? worker.log.at(-1) : text.queued)
    })
    say('prompt', scenario.prompt)
    if (still) {
      say('plan', scenario.plan)
      say('handoff', scenario.handoff)
      report(scenario)
      return
    }

    const asker = scenario.workers.findIndex(
      (worker) => worker.wave === scenario.approvalWave && worker.name === scenario.approval.who
    )
    const work = async (i, order) => {
      const { log } = scenario.workers[i]
      await wait(order * 260)
      for (const [step, line] of log.entries()) {
        if (!live()) return
        if (i === asker && step === log.length - 1) {
          set(perches[i], 'asking', text.waiting)
          say('approval', scenario.approval.command)
          await new Promise((resolve) => {
            onApprove = resolve
          })
          if (!live()) return
          onApprove = null
          says.approval.hidden = true
        }
        set(perches[i], 'working', line)
        await wait(1150 + order * 170)
      }
      if (live()) set(perches[i], 'done', log.at(-1))
    }
    const wave = (number) =>
      Promise.all(
        scenario.workers
          .map((worker, i) => [worker, i])
          .filter(([worker]) => worker.wave === number)
          .map(([, i], order) => work(i, order))
      )

    await wait(900)
    if (!live()) return
    say('plan', scenario.plan)
    await wait(900)
    await wave(1)
    if (!live()) return
    say('handoff', scenario.handoff)
    await wait(500)
    await wave(2)
    if (live()) report(scenario)
  }

  asks.forEach((ask, i) => {
    ask.addEventListener('click', () => play(i))
  })
  if (still) return
  for (const perch of perches) set(perch, 'away', text.queued)
  for (const [name, el] of Object.entries(says)) el.hidden = name !== 'prompt'
  const seen = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return
      seen.disconnect()
      if (run === 0) play(0)
    },
    { rootMargin: '0px 0px -30% 0px' }
  )
  seen.observe($('.tree', night))
}

function initClock() {
  const clock = $('[data-clock]')
  const total = 25 * 60
  let left = total - 1
  let timer = null
  const draw = () => {
    $('[data-time]', clock).textContent =
      `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`
    $('[data-mode]', clock).textContent = timer ? clock.dataset.focus : clock.dataset.paused
    clock.style.setProperty('--spent', String(-(100 * (total - left)) / total))
  }
  const toggle = () => {
    if (timer) {
      clearInterval(timer)
      timer = null
    } else {
      timer = setInterval(() => {
        left = left > 0 ? left - 1 : total
        draw()
      }, 1000)
    }
    draw()
  }
  clock.addEventListener('click', toggle)
  addEventListener('keydown', (event) => {
    if (event.code !== 'Space' || !event.altKey || event.repeat) return
    event.preventDefault()
    toggle()
  })
  draw()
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
      label.textContent = button.dataset.copied
      clearTimeout(timer)
      timer = setTimeout(() => {
        label.textContent = idle
      }, 1600)
    })
  }
}

initEyes()
initPile()
initNight()
initClock()
initCopy()
