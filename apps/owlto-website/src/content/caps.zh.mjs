// Capability scenes (Simplified Chinese): the few things Owlto itself adds on
// top of the coding agents, each told by one looping animation.
export default {
  kicker: '还有这些',
  title: '装上之后，你可以少操心四件事。',
  beta: 'Beta',
  tiers: {
    label: '模型梯队',
    title: '简单的活，不必烧最贵的模型。',
    text: '你排一次顺序。之后每个任务用哪个模型，Router 按难度来挑。',
    inbox: 'Router 手上的任务',
    tasks: ['重构支付模块', '补接口测试', '改一句文案'],
    hard: '难',
    easy: '易',
    rungs: [
      { owl: 'claude-code', agent: 'Claude Code', model: 'Opus 5.5 · 超高' },
      { owl: 'codex', agent: 'Codex', model: 'GPT-5.5 · 高' },
      { owl: 'antigravity', agent: 'Antigravity', model: 'Gemini 3 Pro · 高' },
      { owl: 'claude-code', agent: 'Claude Code', model: 'Haiku 5.5 · 低' }
    ]
  },
  board: {
    label: '全局地图',
    title: '不用挨个窗口去看谁卡住了。',
    text: '所有项目和进度都在一张图上。要你点头的事，会自己冒出来。',
    working: '进行中',
    waiting: '等你批准',
    done: '已完成',
    ask: 'Codex 想要运行',
    command: 'pnpm db:migrate',
    approve: '批准',
    summary: '6 个任务全部完成',
    columns: [
      {
        project: 'api-server',
        cards: [
          ['codex', '邀请接口'],
          ['claude-code', '权限校验']
        ]
      },
      {
        project: 'web-app',
        cards: [
          ['claude-code', '邀请弹窗'],
          ['cursor', 'E2E 测试']
        ]
      },
      {
        project: 'mobile-app',
        cards: [
          ['cursor', '邀请页面'],
          ['antigravity', '推送通知']
        ]
      }
    ]
  },
  memory: {
    label: '记忆',
    title: '同一句话，不用交代第二遍。',
    text: '你的习惯和项目里的门道，Owlto 会记住，下次直接照做。',
    old: '上周的对话',
    lines: ['以后都用 pnpm', '提交前先跑测试', '邀请接口在 api-server'],
    sorting: '整理中',
    chips: ['用 pnpm', '提交前跑测试', '接口在 api-server'],
    fresh: '今天的新对话',
    ask: '给邀请接口加个限流',
    reply: ['在 ', 'api-server', ' 里改，用 ', 'pnpm', ' ', '跑完测试', '再提交。']
  },
  mini: {
    label: '小应用',
    beta: true,
    title: '缺个小工具？说一句就有。',
    text: '告诉 Router 你想要什么。做好之后，按个快捷键就能用。',
    ask: '做个番茄钟，按 ⌥ Space 呼出',
    building: '正在做「番茄钟」',
    ready: '做好了，按 ⌥ Space 试试。',
    app: '番茄钟',
    time: '24:59',
    focus: '专注中',
    buttons: ['暂停', '跳过']
  },
  fleet: {
    kicker: '多设备',
    label: '多设备',
    title: '多台设备？没问题。',
    text: 'Owlto 让手机、电脑和服务器互通消息，一起协作。',
    channel: '测试通道',
    names: ['iPhone', 'MacBook', 'Mac mini', 'Linux 服务器'],
    ask: '跑一遍测试，再部署到预发',
    plan: '测试交给 Mac mini，部署交给服务器。',
    miniRun: '收到，测试在跑',
    miniDone: '312 个测试全过',
    serverRun: '收到，正在部署预发',
    serverDone: '预发已上线',
    report: '测试全过，预发已上线。',
    cards: [
      {
        title: 'iPhone App',
        text: '在手机上看对话、给 Router 发消息、批准请求、叫停 worker。',
        channel: true
      },
      {
        title: '远程 Router',
        text: '坐在一台 Mac 前，直接打开另一台设备上的 Router 来用。',
        channel: true
      },
      {
        title: 'Router 之间协作',
        text: '各台设备上的 Router 互相看得到对方的项目，可以互相发消息、互相求助。',
        channel: true
      },
      {
        title: 'Linux 服务器版',
        text: '在服务器上常驻运行，用命令行或网页界面操作，关掉电脑活儿也不停。'
      }
    ]
  }
}
