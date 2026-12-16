/** Copy for the Features settings page. */
export const featuresEn = {
  'features.title': 'Features',
  'features.beta': 'Beta',
  'features.conversation': 'Conversation',
  'features.singleThread': 'Single thread',
  'features.singleThreadHelp':
    'Write everything in one conversation per device. A message router puts each message in the right thread, or asks you when it cannot tell. Threads show as one list, split by a wavy line, and get no AI titles. Pick its agent and model in Settings → Agents → Message router.',
  'features.memoryPage': 'Show the Memory page',
  'features.memoryPageHelp':
    'Adds Memory to Settings, where you can see and edit what Owlto remembers. Memory works either way.',
  'features.manualDreaming': 'Sort a thread into memory by hand',
  'features.manualDreamingHelp':
    'Adds a button to the top right of each thread. Click it to sort that thread into memory now; the thread waits until it is done.',
  'features.learnOff': 'Turn on Learn from threads in Memory to use this.',
  'features.notes': 'Turn on Notes',
  'features.notesHelp':
    'Adds the Notes page and tab, and lets you save messages as notes. The Router and workers can read and save notes.',
  'features.miniapps': 'Turn on Mini apps',
  'features.miniappsHelp':
    'Ask the Router for a small app, such as an English grammar helper, and use it in its own window. Adds the Apps project and a Mini apps tab in the right sidebar. Apps can use AI on your agent after you allow it.',
  'features.miniappSkill': 'Mini app skill',
  'features.miniappSkillOpen': 'View',
  'features.miniappSkillMissing': 'Could not read the mini app skill.',
  'singleThread.devices': 'Devices',
  'singleThread.thisDevice': 'This Mac',
  'singleThread.newOn': 'New thread on {{device}}',
  'singleThread.routing': 'Finding the thread for this message…',
  'singleThread.send': 'Send',
  'singleThread.placeholder': 'Ask anything. Each message goes to the thread it belongs to.'
}

export const featuresZh: Record<keyof typeof featuresEn, string> = {
  'features.title': '功能',
  'features.beta': 'Beta',
  'features.conversation': '对话',
  'features.singleThread': '单 thread 模式',
  'features.singleThreadHelp':
    '每台设备只有一个对话。消息路由 agent 会把每条消息放进对的 thread，判断不了时先问你。所有 thread 合成一个列表，用波浪线分开，不再用 AI 生成标题。它的 agent 和模型在 设置 → Agents → 消息路由 里选。',
  'features.memoryPage': '显示记忆页面',
  'features.memoryPageHelp':
    '在设置里加上「记忆」，可以查看和编辑 Owlto 记住的内容。关闭时记忆照常工作。',
  'features.manualDreaming': '手动整理记忆',
  'features.manualDreamingHelp':
    '在对话右上角加一个按钮，点击后立即把这段对话整理进记忆，整理完成前对话暂时不能输入。',
  'features.learnOff': '需要先在「记忆」中打开「从对话中整理记忆」。',
  'features.notes': '启用笔记',
  'features.notesHelp':
    '加上笔记页面和右侧栏标签，可以把消息存成笔记。Router 和 worker 可以读取和保存笔记。',
  'features.miniapps': '启用小应用',
  'features.miniappsHelp':
    '让 Router 帮你做一个小应用，比如英语语法助手，并在单独的窗口里使用。打开后会出现 Apps 项目和右侧栏的「小应用」标签。经你允许后，小应用可以通过你的 agent 使用 AI。',
  'features.miniappSkill': '小应用技能',
  'features.miniappSkillOpen': '查看',
  'features.miniappSkillMissing': '读不到小应用技能。',
  'singleThread.devices': '设备',
  'singleThread.thisDevice': '这台 Mac',
  'singleThread.newOn': '在 {{device}} 上新建 thread',
  'singleThread.routing': '正在为这条消息找对应的 thread…',
  'singleThread.send': '发送',
  'singleThread.placeholder': '想做什么都可以说，每条消息会进到它所属的 thread'
}
