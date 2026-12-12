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
  'threadTitles.model': 'Model'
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
  'threadTitles.model': '模型'
}
