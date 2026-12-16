/** Copy for the sidebar thread menu, pinning, renaming a thread, and thread title settings. */
export const threadActionsEn = {
  'threadActions.menu': 'Actions for {{title}}',
  'threadActions.pin': 'Pin',
  'threadActions.unpin': 'Unpin',
  'threadActions.rename': 'Rename',
  'threadActions.pinned': 'Pinned',
  'threadActions.titleField': 'Thread name',
  'threadActions.save': 'Save name',
  'threadActions.cancel': 'Cancel',
  'threadTitles.heading': 'Thread titles',
  'threadTitles.summarize': 'Summarize the first message',
  'threadTitles.summarizeHelp': 'Once, when a thread starts',
  'threadTitles.provider': 'Agent',
  'threadTitles.providerDefault': "Thread's agent ({{agent}})",
  'threadTitles.model': 'Model',
  'threadTitles.routerHeading': 'Message router',
  'threadTitles.routerHelp':
    'Single thread is on, so threads get no AI titles. This agent and model decide which thread each message goes to, and ask you when they cannot tell.',
  'threadTitles.routerProviderDefault': 'Same as new threads ({{agent}})',
  'threadTitles.routerFolder': 'Router notes',
  'threadTitles.routerFolderHelp':
    'MEMORY.md, a summary for each day, and the routing log. Click to open the folder.'
}

export const threadActionsZh: Record<keyof typeof threadActionsEn, string> = {
  'threadActions.menu': '{{title}} 的操作',
  'threadActions.pin': '置顶',
  'threadActions.unpin': '取消置顶',
  'threadActions.rename': '重命名',
  'threadActions.pinned': '置顶',
  'threadActions.titleField': 'Thread 名称',
  'threadActions.save': '保存名称',
  'threadActions.cancel': '取消',
  'threadTitles.heading': 'Thread 标题',
  'threadTitles.summarize': '总结第一条消息',
  'threadTitles.summarizeHelp': '只在新建 thread 时总结一次',
  'threadTitles.provider': 'Agent',
  'threadTitles.providerDefault': '跟随 thread 的 agent（{{agent}}）',
  'threadTitles.model': '模型',
  'threadTitles.routerHeading': '消息路由',
  'threadTitles.routerHelp':
    '已开启单 thread 模式，thread 不再生成 AI 标题。这里的 agent 和模型负责判断每条消息该放进哪个 thread，判断不了时会先问你。',
  'threadTitles.routerProviderDefault': '跟随新 thread 的 agent（{{agent}}）',
  'threadTitles.routerFolder': '路由笔记',
  'threadTitles.routerFolderHelp': 'MEMORY.md、每天的总结和路由日志。点击打开文件夹。'
}
