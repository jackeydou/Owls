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
  'singleThread.conversation': 'Thread',
  'singleThread.send': 'Send',
  'singleThread.toBottom': 'Scroll to bottom',
  'singleThread.placeholder': 'Ask anything. Each message goes to the thread it belongs to.',
  'channels.title': 'Channels',
  'channels.new': 'New channel',
  'channels.onDevice': '#{{name}} on {{device}}',
  'channels.deviceOffline': '{{device}} (offline)',
  'channels.onOfflineDevice': '#{{name}} on {{device}}, offline',
  'channels.runOn': 'Run on {{device}}. Choose another device',
  'channels.runHere': 'This device',
  'channels.ranOn': 'On {{device}}',
  'channels.name': 'Channel name',
  'channels.namePlaceholder': 'e.g. Weekly report',
  'channels.cancel': 'Cancel',
  'channels.instructions': 'Instructions',
  'channels.more': 'More actions for #{{name}}',
  'channels.moreTip': 'More',
  'channels.rename': 'Rename channel',
  'channels.archive': 'Archive',
  'channels.delete': 'Delete',
  'channels.instructionsOf': 'Instructions for #{{name}}',
  'channels.instructionsPlaceholder':
    'What this channel is for and how Owlto should work in it. Leave empty and Owlto asks you in the channel.',
  'channels.save': 'Save',
  'channels.saving': 'Saving…',
  'channels.placeholder': 'Message #{{name}}',
  'channels.greeting':
    'Hello, here in channels we can focus on specific topics or work streams. What would you like to do here?'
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
  'singleThread.conversation': 'Thread',
  'singleThread.send': '发送',
  'singleThread.toBottom': '回到底部',
  'singleThread.placeholder': '想做什么都可以说，每条消息会进到它所属的 thread',
  'channels.title': '频道',
  'channels.new': '新建频道',
  'channels.onDevice': '{{device}} 上的 #{{name}}',
  'channels.deviceOffline': '{{device}}（离线）',
  'channels.onOfflineDevice': '{{device}} 上的 #{{name}}，设备离线',
  'channels.runOn': '在 {{device}} 上执行，点击选择其他设备',
  'channels.runHere': '当前设备',
  'channels.ranOn': '在 {{device}} 上',
  'channels.name': '频道名称',
  'channels.namePlaceholder': '例如：周报',
  'channels.cancel': '取消',
  'channels.instructions': '指令',
  'channels.more': '#{{name}} 的更多操作',
  'channels.moreTip': '更多',
  'channels.rename': '重命名频道',
  'channels.archive': '归档',
  'channels.delete': '删除',
  'channels.instructionsOf': '#{{name}} 的指令',
  'channels.instructionsPlaceholder':
    '这个频道用来做什么，Owlto 在这里应该怎么工作。留空的话 Owlto 会在频道里问你。',
  'channels.save': '保存',
  'channels.saving': '正在保存…',
  'channels.placeholder': '发消息到 #{{name}}',
  'channels.greeting': '你好，在频道里我们可以专注于某个特定的主题或工作方向。你希望在这里做什么？'
}
