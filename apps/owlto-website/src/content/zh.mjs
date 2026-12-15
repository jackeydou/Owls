// Simplified Chinese copy. Mirrors en.mjs key for key.
import caps from './caps.zh.mjs'
import en from './en.mjs'

export default {
  meta: {
    title: 'Owlto：你的 Auto 智能体团队，调度 Claude Code、Codex、Cursor、Antigravity',
    description:
      'Owlto（读作 Auto）是一款开源应用，有 macOS 桌面版和 Linux 服务器版，把 Claude Code、Codex、Cursor 和 Antigravity 组成一支团队。你只需和一只 Router 猫头鹰对话，它按模型梯队规划、派发并汇总结果。还内置笔记和小应用。',
    ogAlt: 'Owlto：你的 Owlto（Auto）智能体团队',
    keywords:
      'Owlto, AI 编程智能体, 多智能体协作, 多 Agent 编排, Claude Code, Codex, Cursor, Antigravity, macOS 应用, Linux 服务器, 并行编程, Agent 调度, 模型梯队, 小应用'
  },
  nav: {
    skip: '跳到正文',
    how: '怎么干活',
    features: '功能',
    start: '快速开始',
    faq: '常见问题',
    docs: '文档',
    changelog: '更新日志',
    download: '下载',
    github: 'GitHub',
    theme: '切换白天或夜晚',
    language: '语言',
    menu: '菜单'
  },
  // The headline keeps the English Owlto / Auto wordplay; the rest is translated.
  hero: {
    ...en.hero,
    kicker: '开源 · macOS 和 Linux',
    sub: '需求只说一遍。Owlto 拆好任务，分给你的编程智能体，做完再来告诉你。',
    cta: '下载 macOS 版',
    ctaNote: 'macOS 13 及以上，Apple 芯片',
    linux: 'Linux 服务器版',
    secondary: '看它怎么干活',
    hoots: ['咕！', '收到。', '叫我？', '在发版了…', 'LGTM'],
    owlLabels: {
      user: '戴墨镜的你',
      router: 'Router 猫头鹰',
      'claude-code': 'Claude Code 猫头鹰',
      codex: 'Codex 猫头鹰',
      cursor: 'Cursor 猫头鹰'
    },
    hint: '它们在盯着你的鼠标，点一只试试。'
  },
  chaos: {
    kicker: '是不是很眼熟',
    title: ['智能体', '越开越多，', '最忙的', '反而是你。'],
    body: '一个窗口在等你批准，一个卡在别人还没做完的接口上，还有一个，你已经想不起来让它干什么了。本来是它们帮你干活，结果变成你在给它们当调度。Owlto 把这份差事接过去。',
    alerts: [
      '等你批准',
      '被 api-server 卡住',
      '这是哪个窗口？',
      '等你回话',
      '合并冲突',
      '用量到上限了'
    ],
    after: '一个对话，剩下的交给 Router。',
    you: '把团队邀请功能做完：API、Web、移动端和文档。',
    router: '收到。拆成 6 个任务，分给 6 只猫头鹰，做完我来汇报。'
  },
  demo: {
    kicker: '看它怎么干活',
    title: '你说一句，整支团队就动起来。',
    body: '挑一个下面的需求试试。Router 会先拆任务，再分给各个智能体，需要你点头时停下来问你，最后把结果讲给你听。',
    note: '这是演示动画，不是真实运行。',
    try: '试一个需求',
    placeholder: '让 Router 规划、派发或跟进…',
    send: '发送',
    projects: '项目',
    working: '进行中',
    done: '已完成',
    planning: '规划中',
    approve: '批准',
    approved: '已批准',
    approvalTitle: '需要你确认',
    replay: '重新播放',
    steps: [
      {
        title: '像跟同事说话一样提需求',
        text: '不用写提示词模板，想要什么直接说。'
      },
      {
        title: 'Router 拆好，分给合适的人',
        text: '哪一块该谁做、用多强的模型，它来安排。'
      },
      {
        title: '大家同时开工，互不打架',
        text: '几个智能体可以同时改同一个项目，各改各的，不会互相覆盖。'
      },
      {
        title: '你只看一份结果',
        text: '要你拿主意的事会来问你。其余的，做完给你一份总结。'
      }
    ],
    scenarios: [
      {
        chip: '上线团队邀请功能',
        prompt: '把团队邀请功能完整做出来：API、Web、移动端和文档。',
        plan: '4 个项目里共 6 个任务。先定 API 契约，契约一出，Web、移动端和文档立刻跟上。',
        workers: [
          {
            owl: 'codex',
            name: 'Codex',
            project: 'api-server',
            task: '邀请 API 与迁移',
            log: ['编写 0042_invites.sql', '编辑 routes/invites.ts', '契约已发布'],
            wave: 1
          },
          {
            owl: 'claude-code',
            name: 'Claude Code',
            project: 'api-server',
            task: '权限校验',
            log: ['读取 auth/policies.ts', '编写 invites.policy.test.ts', '18 个测试通过'],
            wave: 1
          },
          {
            owl: 'claude-code',
            name: 'Claude Code',
            project: 'web-app',
            task: '邀请弹窗',
            log: ['读取 API 契约', '编辑 InviteDialog.tsx', '类型检查通过'],
            wave: 2
          },
          {
            owl: 'codex',
            name: 'Codex',
            project: 'web-app',
            task: '端到端测试',
            log: ['编写 invites.spec.ts', '运行 playwright', '6 个用例通过'],
            wave: 2
          },
          {
            owl: 'cursor',
            name: 'Cursor',
            project: 'mobile-app',
            task: '邀请页面',
            log: ['读取 API 契约', '编辑 InviteScreen.tsx', 'iOS 构建通过'],
            wave: 2
          },
          {
            owl: 'cursor',
            name: 'Cursor',
            project: 'docs-site',
            task: 'API 文档',
            log: ['读取 API 契约', '编写 docs/invites.md', '链接检查通过'],
            wave: 2
          }
        ],
        approval: {
          who: 'Codex',
          command: 'pnpm db:migrate'
        },
        handoff: '邀请接口的契约已就绪，现在交给 Web、移动端和文档。',
        report: '已上线。团队邀请全链路可用：API、Web 弹窗、移动端页面和文档，新增 24 个测试。',
        stats: ['6 个 worker', '4 个项目', '改动 31 个文件', '已创建 4 个 PR', '检查通过']
      },
      {
        chip: '发版后结账挂了',
        prompt: '昨晚发版后结账开始失败。找出原因，把所有受影响的地方都修好，并加上防护。',
        plan: '三只猫头鹰并行排查。原因一明确，修复就同步到所有受影响的服务。',
        workers: [
          {
            owl: 'claude-code',
            name: 'Claude Code',
            project: 'billing-api',
            task: '追踪失败的支付',
            log: ['读取错误日志', '重放一次失败请求', '发现：金额被当成字符串'],
            wave: 1
          },
          {
            owl: 'codex',
            name: 'Codex',
            project: 'web-app',
            task: '检查结账表单',
            log: ['读取 Checkout.tsx', '对比上次发版', '发现同样的类型转换'],
            wave: 1
          },
          {
            owl: 'cursor',
            name: 'Cursor',
            project: 'infra',
            task: '对比部署配置',
            log: ['对比 staging 与 prod', '读取 deploy.yml', '配置无差异'],
            wave: 1
          },
          {
            owl: 'claude-code',
            name: 'Claude Code',
            project: 'billing-api',
            task: '校验并修复',
            log: ['编辑 payments.ts', '编写回归测试', '42 个测试通过'],
            wave: 2
          },
          {
            owl: 'codex',
            name: 'Codex',
            project: 'web-app',
            task: '修复表单',
            log: ['编辑 Checkout.tsx', '运行 pnpm test', '检查通过'],
            wave: 2
          },
          {
            owl: 'cursor',
            name: 'Cursor',
            project: 'mobile-app',
            task: '移动端同样的问题',
            log: ['读取 CheckoutScreen.tsx', '编辑 currency.ts', '测试通过'],
            wave: 2
          }
        ],
        approval: {
          who: 'Claude Code',
          command: 'git push origin fix/currency-cast'
        },
        handoff: '原因找到了：金额被当成字符串发送。修复正在同步到 billing、Web 和移动端。',
        report:
          '三个服务都已修复。发版后金额被当成字符串发送，现在三处都做了校验，并补了回归测试。',
        stats: ['6 个 worker', '4 个项目', '改动 8 个文件', '已创建 3 个 PR', '检查通过']
      },
      {
        chip: '推广新的设计变量',
        prompt: '把新的颜色变量推广到 Web、移动端和文档，并移除旧变量。',
        plan: '设计系统先发布变量，然后三个应用同时迁移，再由一只猫头鹰清理遗留。',
        workers: [
          {
            owl: 'cursor',
            name: 'Cursor',
            project: 'design-system',
            task: '发布 tokens v2',
            log: ['编辑 tokens.json', '运行 build:tokens', '已发布 2.0.0'],
            wave: 1
          },
          {
            owl: 'claude-code',
            name: 'Claude Code',
            project: 'design-system',
            task: '编写 codemod',
            log: ['读取旧变量用法', '编写 codemod.ts', '试运行：212 处匹配'],
            wave: 1
          },
          {
            owl: 'claude-code',
            name: 'Claude Code',
            project: 'web-app',
            task: '迁移 Web',
            log: ['运行 codemod', '修复 9 处特殊情况', '视觉测试通过'],
            wave: 2
          },
          {
            owl: 'cursor',
            name: 'Cursor',
            project: 'mobile-app',
            task: '迁移移动端',
            log: ['运行 codemod', '编辑 theme.ts', 'iOS 构建通过'],
            wave: 2
          },
          {
            owl: 'codex',
            name: 'Codex',
            project: 'docs-site',
            task: '迁移文档',
            log: ['运行 codemod', '编辑 tokens.md', '链接检查通过'],
            wave: 2
          },
          {
            owl: 'codex',
            name: 'Codex',
            project: 'web-app',
            task: '清理旧变量',
            log: ['扫描写死的颜色', '移除 14 处遗留', '旧变量已清零'],
            wave: 2
          }
        ],
        approval: {
          who: 'Cursor',
          command: 'pnpm publish --tag next'
        },
        handoff: 'tokens 2.0.0 和 codemod 已就绪，三个应用现在开始迁移。',
        report: '推广完成。Web、移动端和文档都已使用新变量，旧变量已全部移除。',
        stats: ['6 个 worker', '4 个项目', '替换 212 处', '已创建 4 个 PR', '检查通过']
      }
    ],
    queued: '排队中',
    owlsWorking: '只猫头鹰在工作'
  },
  caps,
  start: {
    kicker: '快速开始',
    title: '几分钟就能用上。',
    body: '桌面版需要 Apple 芯片的 Mac 和 macOS 13 及以上；服务器版需要 Linux（x64 或 arm64）和 Node 22.16 及以上。',
    copy: '复制',
    copied: '已复制',
    more: '想看完整流程？',
    moreLink: '一步步完成第一个任务',
    agentsLink: '连接各个智能体',
    steps: [
      {
        title: '安装 Owlto',
        text: '桌面版：下载最新的 .dmg，打开后把 Owlto 拖进“应用程序”文件夹。服务器版：在 Linux 上解压后直接运行，用命令行或网页界面操作。',
        action: '下载 macOS 版',
        linux: 'Linux 服务器版',
        linuxCommands: [
          'curl -L https://github.com/jackeydou/Owls/releases/latest/download/owlto-server-linux-x64.tar.gz | tar -xz',
          'owlto-server/bin/owlto.mjs serve'
        ]
      },
      {
        title: '至少安装一个编程智能体',
        text: 'Owlto 靠你已经在用的智能体干活：Claude Code、Codex、Cursor 或 Antigravity。在运行 Owlto 的那台机器上装一个或多个，并在终端里登录一次。'
      },
      {
        title: '连接并开始对话',
        text: '打开设置（⌘,）→ Agents，点“连接”；服务器上运行 owlto agents connect。然后按 ⌘N，把需求告诉 Router。'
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
    kicker: '放心用',
    title: '代码和账号，都留在你自己手里。',
    items: [
      {
        title: '运行在你自己的机器上',
        text: 'Owlto 跑在你的电脑或你自己的服务器上，使用的是你自己安装并登录的智能体。'
      },
      {
        title: '从不复制你的登录信息',
        text: 'Owlto 不会复制你的密码或登录令牌，只读取账号状态，用来显示你当前登录的身份。'
      },
      {
        title: '开源',
        text: '代码以 AGPL-3.0 协议公开。你可以阅读、自行构建，或一起把它做得更好。'
      }
    ],
    caution: '只打开你信任的项目。编程智能体可能会遵循项目内保存的指令和设置。'
  },
  faq: {
    kicker: '常见问题',
    title: '你可能想问的。',
    items: [
      {
        q: 'Owlto 是什么？',
        a: 'Owlto 是一款开源应用，面向使用 AI 编程智能体的人，有 macOS 桌面版和 Linux 服务器版。你不必再在多个终端窗口之间来回切换，只需和一只 Router 猫头鹰对话：它规划任务，把每一部分交给 worker（Claude Code、Codex、Cursor 或 Antigravity），盯着进度，最后给你一个清楚的答复。'
      },
      {
        q: 'Owlto 怎么读？',
        a: 'Owlto 读作“Auto”。这个名字把 owl（猫头鹰）和 auto（自动）合在一起：一支猫头鹰编程团队替你调度智能体，而批准权始终在你手里。'
      },
      {
        q: 'Owlto 支持哪些编程智能体？',
        a: 'Owlto 支持 Claude Code、Codex、Cursor 和 Antigravity。你需要自行安装并登录，然后在“设置 → Agents”中连接。四者都可以运行 worker，每个对话也可以自己选由谁当 Router。在“设置 → Agents”的模型梯队里，你告诉 Router 简单和困难的任务分别用哪个 agent、模型和推理强度。'
      },
      {
        q: 'Owlto 是开源的吗？',
        a: '是。Owlto 以 GNU AGPL-3.0 协议开源。各编程智能体需要单独安装，使用你自己的账号和套餐，并遵循各自的条款。'
      },
      {
        q: '运行 Owlto 需要什么？',
        a: '桌面版需要 Apple 芯片（M1 及以上）、macOS 13 Ventura 及以上；服务器版需要 Linux（x64 或 arm64）和 Node 22.16 及以上。两者都要至少安装并登录了 Claude Code、Codex、Cursor、Antigravity 中的一个。'
      },
      {
        q: '多个智能体怎样同时改同一个项目？',
        a: '每个改代码的 worker 都在自己的 git worktree 和分支上工作，从你已提交的文件开始，所以多个 worker 可以同时修改代码而互不覆盖。Owlto 不会替你合并：你审阅每个分支，再合并或创建 PR。如果两个分支改了同一处代码，需要在合并时解决冲突。'
      },
      {
        q: 'Owlto 会看到我的密码或 API 令牌吗？',
        a: 'Owlto 运行在你自己的机器上，使用你自己安装并登录的智能体。它不会复制这些智能体的密码或登录令牌，只读取账号状态，用来显示你当前登录的身份。如果你连接 GitHub 或 App Store Connect，这些密钥会加密保存在本机。'
      },
      {
        q: 'Router 是什么？',
        a: 'Router 是和你对话的那只猫头鹰（中文界面称为“协调者”）。它把你的需求变成计划，挑选合适的 worker，跟踪进度，并汇总最终结果。它从不亲自改文件，也不能替你批准：需要你确认的请求会停在输入框上方。'
      },
      {
        q: '我可以直接和某个 worker 对话吗？',
        a: '可以。在输入框里输入 @，即可为对话选择项目，或直接找某个 worker。你也可以点击任意 worker 查看它正在做什么。'
      },
      {
        q: 'Owlto 支持 Linux 或 Windows 吗？',
        a: '支持 Linux。服务器版在 Linux（x64 和 arm64）上无界面运行，用命令行或网页界面操作，网页界面通过 SSH 隧道或 Tailscale 访问。iOS 模拟器面板和小应用只在 macOS 桌面版里有。目前不支持 Windows。'
      },
      {
        q: '怎么安装 Owlto？',
        a: 'macOS：从本站下载最新的 .dmg，打开后把 Owlto 拖进“应用程序”文件夹，之后 Owlto 会在后台检查更新。Linux：从 GitHub Releases 下载 owlto-server 的压缩包，解压后运行 owlto serve。'
      }
    ]
  },
  cta: {
    title: '把调度的活儿交出去吧。',
    body: '装上 Owlto，接上你已经在用的智能体，然后去做只有你能做的事。',
    button: '下载 macOS 版',
    linux: 'Linux 服务器版',
    star: '在 GitHub 上点个 Star'
  },
  docs: {
    label: '文档',
    siteTitle: 'Owlto 文档',
    menu: '文档目录',
    breadcrumb: '面包屑导航',
    onThisPage: '本页内容',
    related: '相关页面',
    pager: '上一页和下一页',
    prev: '上一页',
    next: '下一页',
    updated: '最近审阅',
    edit: '在 GitHub 上建议修改',
    feedback: '反馈文档问题',
    groupOrder: ['start', 'guides', 'concepts', 'reference'],
    groups: {
      start: '入门',
      guides: '使用指南',
      concepts: '概念',
      reference: '参考与帮助'
    }
  },
  changelog: {
    label: '更新日志',
    title: 'Owlto 更新日志',
    description:
      'Owlto 每个版本的新功能、改动和修复。Owlto 是一款把 Claude Code、Codex、Cursor 和 Antigravity 组成团队的开源应用。',
    lead: 'Owlto 每个版本带来了什么，最新的在最上面。Owlto 会自动更新，重启后就能用上。',
    menu: '全部版本',
    versions: '版本',
    latest: '最新',
    beta: 'Beta',
    details: '全部改动',
    changes: '改动',
    fixes: '修复',
    download: '下载最新版本',
    feed: '订阅（Atom）',
    updated: '最新版本',
    source: '在 GitHub 上查看 CHANGELOG.md',
    languageNote: '更新内容目前以英文撰写。'
  },
  legal: {
    updated: '最后更新',
    source: '在 GitHub 上查看此页'
  },
  footer: {
    tagline: '你的 Owlto（Auto）智能体团队：一支猫头鹰编程团队，在 Mac 和 Linux 上。',
    product: '产品',
    project: '项目',
    docs: '文档',
    docsHome: '文档首页',
    releases: '版本发布',
    changelog: '更新日志',
    support: '支持',
    privacy: '隐私政策',
    issues: '反馈问题',
    contributing: '参与贡献',
    license: 'AGPL-3.0 协议',
    legal:
      'Claude Code、Codex、Cursor 和 Antigravity 需单独安装，并遵循各自的条款。其名称归各自所有者所有。',
    madeBy: '由 Owlto 贡献者制作。'
  }
}
