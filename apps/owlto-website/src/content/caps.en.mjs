// Capability scenes (English): the few things Owlto itself adds on top of the
// coding agents, each told by one looping animation. Mirrors caps.zh.mjs.
export default {
  kicker: 'And then some',
  title: 'Five things you can stop worrying about.',
  beta: 'Beta',
  tiers: {
    label: 'Model tiers',
    title: 'Small jobs should not burn your best model.',
    text: 'Rank your models once. The Router picks one for each task by how hard it is.',
    inbox: "On the Router's desk",
    tasks: ['Refactor payments', 'Add API tests', 'Fix a typo'],
    hard: 'Hard',
    easy: 'Easy',
    rungs: [
      { owl: 'claude-code', agent: 'Claude Code', model: 'Opus 5.5 · max' },
      { owl: 'codex', agent: 'Codex', model: 'GPT-5.5 · high' },
      { owl: 'antigravity', agent: 'Antigravity', model: 'Gemini 3 Pro · high' },
      { owl: 'claude-code', agent: 'Claude Code', model: 'Haiku 5.5 · low' }
    ]
  },
  board: {
    label: 'Overview',
    title: 'No more checking every window to see who is stuck.',
    text: 'Every project and its progress on one board. Anything that needs your OK comes to you.',
    working: 'Working',
    waiting: 'Needs your OK',
    done: 'Done',
    ask: 'Codex wants to run',
    command: 'pnpm db:migrate',
    approve: 'Approve',
    summary: 'All 6 tasks done',
    columns: [
      {
        project: 'api-server',
        cards: [
          ['codex', 'Invite API'],
          ['claude-code', 'Auth checks']
        ]
      },
      {
        project: 'web-app',
        cards: [
          ['claude-code', 'Invite dialog'],
          ['cursor', 'E2E tests']
        ]
      },
      {
        project: 'mobile-app',
        cards: [
          ['cursor', 'Invite screen'],
          ['antigravity', 'Push alerts']
        ]
      }
    ]
  },
  memory: {
    label: 'Memory',
    title: 'Never explain the same thing twice.',
    text: 'Owlto remembers your habits and how each project works, so the next conversation starts already knowing.',
    old: "Last week's conversation",
    lines: ['Always use pnpm', 'Run tests before committing', 'Invites live in api-server'],
    sorting: 'Sorting',
    chips: ['Use pnpm', 'Test before commit', 'Invites: api-server'],
    fresh: "Today's new conversation",
    ask: 'Rate-limit the invite endpoint',
    reply: ['Changing it in ', 'api-server', ', then ', 'pnpm', ' ', 'tests before the commit', '.']
  },
  mini: {
    label: 'Mini apps',
    beta: true,
    title: 'Need a little tool? Just ask.',
    text: 'Tell the Router what you want. Once it is built, it is one hotkey away.',
    ask: 'Make me a focus timer on ⌥ Space',
    building: 'Building "Focus timer"',
    ready: 'Done. Press ⌥ Space to try it.',
    app: 'Focus timer',
    time: '24:59',
    focus: 'Focusing',
    buttons: ['Pause', 'Skip']
  },
  devices: {
    label: 'Every device',
    title: 'Step away. The work keeps going.',
    text: 'Ask from your phone, let a server do the work, and find the result waiting on your Mac. The iPhone app is on the beta channel for now.',
    phone: 'iPhone',
    server: 'Linux server',
    mac: 'Mac',
    ask: 'Fix the login page bug',
    report: 'Fixed. PR is open.',
    command: '$ owlto serve',
    working: '2 workers on it',
    finished: '2 workers done',
    thread: 'Fix login page bug',
    stateWorking: 'Working',
    stateDone: 'Done'
  }
}
