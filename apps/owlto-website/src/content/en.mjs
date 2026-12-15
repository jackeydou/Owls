// English copy. Keep facts in sync with the repository README.
import caps from './caps.en.mjs'

export default {
  meta: {
    title: 'Owlto: your auto agent team for Claude Code, Codex, Cursor, and Antigravity',
    description:
      'Owlto (say "auto") is an open-source app for macOS and Linux servers that runs Claude Code, Codex, Cursor, and Antigravity as one team. Say what you want once: a Router owl splits the work, hands it out, and reports back.',
    ogAlt: 'Owlto: your Owlto (auto) agent team',
    keywords:
      'Owlto, AI coding agents, multi-agent orchestration, Claude Code, Codex, Cursor, Antigravity, macOS app, Linux server, parallel coding agents, agent router, model tiers, mini apps'
  },
  nav: {
    skip: 'Skip to content',
    how: 'How it works',
    features: 'Features',
    start: 'Get started',
    faq: 'FAQ',
    docs: 'Docs',
    changelog: 'Changelog',
    download: 'Download',
    github: 'GitHub',
    theme: 'Switch between day and night',
    language: 'Language',
    menu: 'Menu'
  },
  hero: {
    kicker: 'Open source · macOS and Linux',
    title: ['Your', 'agent team'],
    sub: 'Say what you want once. Owlto splits up the work, hands it to your coding agents, and comes back when it is done.',
    cta: 'Download for macOS',
    ctaNote: 'macOS 13 or later on Apple silicon',
    linux: 'Linux server',
    secondary: 'See it work',
    hoots: ['Hoo!', 'On it.', 'Whooo, me?', 'Shipping…', 'LGTM'],
    owlLabels: {
      user: 'You, in sunglasses',
      router: 'Router owl',
      'claude-code': 'Claude Code owl',
      codex: 'Codex owl',
      cursor: 'Cursor owl'
    },
    hint: 'Psst: they are watching your cursor. Click one.',
    auto: 'Auto'
  },
  chaos: {
    kicker: 'Sound familiar?',
    title: ['More agents.', 'Somehow,', 'more work', 'for you.'],
    body: 'One window is waiting for a yes. Another is stuck on an API that is not finished yet. A third, you no longer remember what you asked it to do. The agents were supposed to do the work, and somehow you became their dispatcher. Owlto takes that job off your hands.',
    alerts: [
      'Waiting for approval',
      'Blocked on api-server',
      'Which tab was this?',
      'Needs input',
      'Merge conflict',
      'Usage limit reached'
    ],
    after: 'One conversation. The Router handles the rest.',
    you: 'Ship team invites across the API, web, mobile, and docs.',
    router: 'On it. Six tasks, six owls. I will report back when they are done.'
  },
  demo: {
    kicker: 'See it work',
    title: 'You say it once. The whole team gets moving.',
    body: 'Pick a request below. The Router breaks it down, hands the pieces out, stops to ask when something needs your OK, and tells you how it went.',
    note: 'A simulated walkthrough, not a live run.',
    try: 'Try a request',
    placeholder: 'Ask the Router to plan, dispatch, or follow up…',
    send: 'Send',
    projects: 'Projects',
    working: 'working',
    done: 'done',
    planning: 'Planning',
    approve: 'Approve',
    approved: 'Approved',
    approvalTitle: 'Needs your OK',
    replay: 'Replay',
    steps: [
      {
        title: 'Ask like you would ask a teammate',
        text: 'No prompt templates. Just say what you want.'
      },
      {
        title: 'The Router splits it up',
        text: 'It decides who does what, and how strong a model each part needs.'
      },
      {
        title: 'Everyone works at once',
        text: 'Several agents can change the same project at the same time without stepping on each other.'
      },
      {
        title: 'You read one report',
        text: 'Anything that needs your call comes to you. Everything else arrives as one summary.'
      }
    ],
    scenarios: [
      {
        chip: 'Ship team invites',
        prompt: 'Ship team invites end to end: API, web, mobile, and docs.',
        plan: 'Six tasks across four projects. The API contract goes first; web, mobile, and docs follow as soon as it lands.',
        workers: [
          {
            owl: 'codex',
            name: 'Codex',
            project: 'api-server',
            task: 'Invites API + migration',
            log: ['Writing 0042_invites.sql', 'Editing routes/invites.ts', 'Contract published'],
            wave: 1
          },
          {
            owl: 'claude-code',
            name: 'Claude Code',
            project: 'api-server',
            task: 'Permission checks',
            log: ['Reading auth/policies.ts', 'Writing invites.policy.test.ts', '18 tests passing'],
            wave: 1
          },
          {
            owl: 'claude-code',
            name: 'Claude Code',
            project: 'web-app',
            task: 'Invite dialog',
            log: ['Reading the API contract', 'Editing InviteDialog.tsx', 'Typecheck passing'],
            wave: 2
          },
          {
            owl: 'codex',
            name: 'Codex',
            project: 'web-app',
            task: 'End-to-end tests',
            log: ['Writing invites.spec.ts', 'Running playwright', '6 specs passing'],
            wave: 2
          },
          {
            owl: 'cursor',
            name: 'Cursor',
            project: 'mobile-app',
            task: 'Invite screen',
            log: ['Reading the API contract', 'Editing InviteScreen.tsx', 'iOS build passing'],
            wave: 2
          },
          {
            owl: 'cursor',
            name: 'Cursor',
            project: 'docs-site',
            task: 'API reference',
            log: ['Reading the API contract', 'Writing docs/invites.md', 'Links checked'],
            wave: 2
          }
        ],
        approval: {
          who: 'Codex',
          command: 'pnpm db:migrate'
        },
        handoff: 'The invites contract is in. Handing it to web, mobile, and docs.',
        report:
          'Shipped. Team invites work end to end: API, web dialog, mobile screen, and docs, with 24 new tests.',
        stats: ['6 workers', '4 projects', '31 files changed', '4 PRs opened', 'Checks passing']
      },
      {
        chip: 'Checkout broke after deploy',
        prompt:
          'Checkout started failing after last night’s deploy. Find it, fix it everywhere, and add a guard.',
        plan: 'Three owls investigate in parallel. Once the cause is clear, the fix fans out to every service that shares it.',
        workers: [
          {
            owl: 'claude-code',
            name: 'Claude Code',
            project: 'billing-api',
            task: 'Trace failed payments',
            log: [
              'Reading error logs',
              'Replaying a failed request',
              'Found: amount sent as string'
            ],
            wave: 1
          },
          {
            owl: 'codex',
            name: 'Codex',
            project: 'web-app',
            task: 'Check the checkout form',
            log: ['Reading Checkout.tsx', 'Diffing the last deploy', 'Found the same cast'],
            wave: 1
          },
          {
            owl: 'cursor',
            name: 'Cursor',
            project: 'infra',
            task: 'Compare deploy configs',
            log: ['Diffing staging and prod', 'Reading deploy.yml', 'No config drift'],
            wave: 1
          },
          {
            owl: 'claude-code',
            name: 'Claude Code',
            project: 'billing-api',
            task: 'Validate and fix',
            log: ['Editing payments.ts', 'Writing a regression test', '42 tests passing'],
            wave: 2
          },
          {
            owl: 'codex',
            name: 'Codex',
            project: 'web-app',
            task: 'Fix the form',
            log: ['Editing Checkout.tsx', 'Running pnpm test', 'Checks green'],
            wave: 2
          },
          {
            owl: 'cursor',
            name: 'Cursor',
            project: 'mobile-app',
            task: 'Same bug on mobile',
            log: ['Reading CheckoutScreen.tsx', 'Editing currency.ts', 'Tests passing'],
            wave: 2
          }
        ],
        approval: {
          who: 'Claude Code',
          command: 'git push origin fix/currency-cast'
        },
        handoff:
          'Cause found: the amount is sent as a string. Sending the fix to billing, web, and mobile.',
        report:
          'Fixed in three services. The amount was sent as a string after the deploy; all three now validate it, with a regression test.',
        stats: ['6 workers', '4 projects', '8 files changed', '3 PRs opened', 'Checks passing']
      },
      {
        chip: 'Roll out new design tokens',
        prompt: 'Roll the new color tokens out to web, mobile, and docs, and remove the old ones.',
        plan: 'The design system publishes the tokens first. Then three apps migrate at the same time, and one owl sweeps for leftovers.',
        workers: [
          {
            owl: 'cursor',
            name: 'Cursor',
            project: 'design-system',
            task: 'Publish tokens v2',
            log: ['Editing tokens.json', 'Running build:tokens', 'Published 2.0.0'],
            wave: 1
          },
          {
            owl: 'claude-code',
            name: 'Claude Code',
            project: 'design-system',
            task: 'Write the codemod',
            log: ['Reading old token usage', 'Writing codemod.ts', 'Dry run: 212 matches'],
            wave: 1
          },
          {
            owl: 'claude-code',
            name: 'Claude Code',
            project: 'web-app',
            task: 'Migrate web',
            log: ['Running the codemod', 'Fixing 9 edge cases', 'Visual tests passing'],
            wave: 2
          },
          {
            owl: 'cursor',
            name: 'Cursor',
            project: 'mobile-app',
            task: 'Migrate mobile',
            log: ['Running the codemod', 'Editing theme.ts', 'iOS build passing'],
            wave: 2
          },
          {
            owl: 'codex',
            name: 'Codex',
            project: 'docs-site',
            task: 'Migrate docs',
            log: ['Running the codemod', 'Editing tokens.md', 'Links checked'],
            wave: 2
          },
          {
            owl: 'codex',
            name: 'Codex',
            project: 'web-app',
            task: 'Sweep for old tokens',
            log: ['Scanning hard-coded colors', 'Removing 14 leftovers', '0 old tokens left'],
            wave: 2
          }
        ],
        approval: {
          who: 'Cursor',
          command: 'pnpm publish --tag next'
        },
        handoff: 'Tokens 2.0.0 and the codemod are ready. Three apps start migrating now.',
        report: 'Rolled out. Web, mobile, and docs use the new tokens, and the old ones are gone.',
        stats: ['6 workers', '4 projects', '212 replacements', '4 PRs opened', 'Checks passing']
      }
    ],
    queued: 'queued',
    owlsWorking: 'owls working'
  },
  caps,
  start: {
    kicker: 'Get started',
    title: 'Up and running in minutes.',
    body: 'The desktop app needs an Apple silicon Mac on macOS 13 or later. The server needs Linux (x64 or arm64) and Node 22.16 or later.',
    copy: 'Copy',
    copied: 'Copied',
    more: 'Want the full walkthrough?',
    moreLink: 'Your first task, step by step',
    agentsLink: 'Connecting each agent',
    steps: [
      {
        title: 'Install Owlto',
        text: 'On a Mac, download the .dmg and drag Owlto into Applications. On a Linux server, unpack it and run it; you drive it from the command line or a web page.',
        action: 'Download for macOS',
        linux: 'Linux server',
        linuxCommands: [
          'curl -L https://github.com/jackeydou/Owls/releases/latest/download/owlto-server-linux-x64.tar.gz | tar -xz',
          'owlto-server/bin/owlto.mjs serve'
        ]
      },
      {
        title: 'Install at least one coding agent',
        text: 'Owlto works through the agents you already use: Claude Code, Codex, Cursor, or Antigravity. Install one or more on the machine that runs Owlto and sign in once in a terminal.'
      },
      {
        title: 'Connect it and start a conversation',
        text: 'Open Settings (⌘,) → Agents and click Connect; on a server, run owlto agents connect. Then press ⌘N and tell the Router what you need.'
      }
    ],
    agents: [
      {
        name: 'Claude Code',
        command: 'curl -fsSL https://claude.ai/install.sh | bash'
      },
      {
        name: 'Codex',
        command: 'brew install --cask codex'
      },
      {
        name: 'Cursor',
        command: 'curl https://cursor.com/install -fsS | bash'
      }
    ]
  },
  trust: {
    kicker: 'Private by design',
    title: 'Your code and your accounts stay with you.',
    items: [
      {
        title: 'Runs on your own machine',
        text: 'Owlto runs on your computer or your own server, with the agents you installed and signed in to yourself.'
      },
      {
        title: 'Never copies your sign-in',
        text: 'Owlto never copies your passwords or sign-in tokens. It only reads your account status to show who you are signed in as.'
      },
      {
        title: 'Open source',
        text: 'The code is public under AGPL-3.0. Read it, build it, or help make it better.'
      }
    ],
    caution:
      'Only open projects you trust. Your coding agents may follow instructions and settings stored inside a project.'
  },
  faq: {
    kicker: 'FAQ',
    title: 'Questions, answered.',
    items: [
      {
        q: 'What is Owlto?',
        a: 'Owlto is an open-source app for people who use AI coding agents, with a macOS desktop app and a Linux server. Instead of juggling several terminal windows, you chat with one Router owl. It plans the work, sends each part to a worker (Claude Code, Codex, Cursor, or Antigravity), keeps an eye on them, and comes back with one clear answer.'
      },
      {
        q: 'How do you pronounce Owlto?',
        a: 'Owlto sounds like "auto". The name joins "owl" and "auto": a team of coding owls that runs your agents for you, while approvals stay in your hands.'
      },
      {
        q: 'Which coding agents does Owlto work with?',
        a: 'Owlto works with Claude Code, Codex, Cursor, and Antigravity. You install and sign in to them yourself, then connect them in Settings → Agents. All four can run workers, and each thread picks which one runs its Router. Model tiers in Settings → Agents tell the Router which agent, model, and effort to use for easy and hard tasks.'
      },
      {
        q: 'Is Owlto open source?',
        a: 'Yes. Owlto is open source under the GNU AGPL-3.0 license. The coding agents are installed separately, use your own accounts and plans, and follow their own terms.'
      },
      {
        q: 'What do I need to run Owlto?',
        a: 'The desktop app needs a Mac with Apple silicon (M1 or later) on macOS 13 Ventura or later. The server needs Linux (x64 or arm64) and Node 22.16 or later. Either way you need at least one of Claude Code, Codex, Cursor, or Antigravity installed and signed in.'
      },
      {
        q: 'How do several agents work on the same project at once?',
        a: 'Each worker that edits code gets its own git worktree on its own branch, starting from your committed files, so several workers can change code at the same time without overwriting each other. Owlto does not merge for you: you review each branch and merge it or open a pull request. If two branches change the same lines, you resolve the conflict when you merge.'
      },
      {
        q: 'Does Owlto see my passwords or API tokens?',
        a: 'Owlto runs on your own machine and uses the agents you installed and signed in to yourself. It never copies their passwords or sign-in tokens; it only reads your account status to show who you are signed in as. If you connect GitHub or App Store Connect, those keys are stored encrypted on that machine.'
      },
      {
        q: 'What is the Router?',
        a: 'The Router is the owl you talk to. It turns your request into a plan, picks the right workers, watches their progress, and sums up the result. It never edits files itself, and it can’t approve anything for you: requests that need your OK wait above the message box.'
      },
      {
        q: 'Can I talk to one worker directly?',
        a: 'Yes. Type @ in the message box to pick a project for a conversation or to address one worker yourself. You can also click any worker to see what it is doing.'
      },
      {
        q: 'Does Owlto run on Linux or Windows?',
        a: 'Linux, yes. The server runs headless on Linux (x64 and arm64), and you drive it from the command line or a web page reached over an SSH tunnel or Tailscale. The iOS Simulator panel and mini apps are only in the macOS desktop app. Windows is not supported yet.'
      },
      {
        q: 'How do I install Owlto?',
        a: 'On a Mac, download the latest .dmg from this site, open it, and drag Owlto into your Applications folder; it then keeps itself up to date. On Linux, download the owlto-server archive from GitHub Releases, unpack it, and run owlto serve.'
      }
    ]
  },
  cta: {
    title: 'Hand off the juggling.',
    body: 'Install Owlto, connect the agents you already use, and get back to the work only you can do.',
    button: 'Download for macOS',
    linux: 'Linux server',
    star: 'Star on GitHub'
  },
  docs: {
    label: 'Docs',
    siteTitle: 'Owlto Docs',
    menu: 'Docs menu',
    breadcrumb: 'Breadcrumb',
    onThisPage: 'On this page',
    related: 'Related pages',
    pager: 'Previous and next page',
    prev: 'Previous',
    next: 'Next',
    updated: 'Last reviewed',
    edit: 'Suggest an edit on GitHub',
    feedback: 'Report a docs problem',
    groupOrder: ['start', 'guides', 'concepts', 'reference'],
    groups: {
      start: 'Get started',
      guides: 'Guides',
      concepts: 'Concepts',
      reference: 'Reference and help'
    }
  },
  changelog: {
    label: 'Changelog',
    title: 'Owlto changelog',
    description:
      'Every Owlto release in plain words: the new features, changes, and fixes in each version of the app that runs Claude Code, Codex, Cursor, and Antigravity as one team.',
    lead: 'What is new in each version of Owlto, newest first. Owlto updates itself, so you get these on the next restart.',
    menu: 'All versions',
    versions: 'Versions',
    latest: 'Latest',
    beta: 'Beta',
    details: 'All changes',
    changes: 'Changes',
    fixes: 'Fixes',
    download: 'Download the latest version',
    feed: 'Subscribe (Atom feed)',
    updated: 'Latest release',
    source: 'View CHANGELOG.md on GitHub',
    languageNote: null
  },
  legal: {
    updated: 'Last updated',
    source: 'View this page on GitHub'
  },
  footer: {
    tagline: 'Your Owlto (auto) agent team: coding owls on your Mac and your Linux server.',
    product: 'Product',
    project: 'Project',
    docs: 'Docs',
    docsHome: 'Documentation',
    releases: 'Releases',
    changelog: 'Changelog',
    support: 'Support',
    privacy: 'Privacy policy',
    issues: 'Report an issue',
    contributing: 'Contributing',
    license: 'AGPL-3.0 license',
    legal:
      'Claude Code, Codex, Cursor, and Antigravity are installed separately and follow their own terms. Their names belong to their respective owners.',
    madeBy: 'Made by the Owlto contributors.'
  }
}
