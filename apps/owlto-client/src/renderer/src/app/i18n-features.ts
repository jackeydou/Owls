/** Copy for the Features settings page. */
export const featuresEn = {
  'features.title': 'Features',
  'features.beta': 'Beta',
  'features.conversation': 'Conversation',
  'features.hideThreads': 'Hide Threads',
  'features.hideThreadsHelp':
    'Removes Threads and its new thread button from the sidebar, so you write only in General and channels, where each message goes to the thread it belongs to. Your threads are kept.',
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
  'features.goals': 'Turn on channel goals',
  'features.goalsHelp':
    'Channel agents draft goals and tasks, you start them, and the agent follows them up. Adds the goal panel to channels.',
  'features.workflows': 'Turn on Owlto Workflow',
  'features.workflowsHelp':
    'Every worker, whatever its permission, can write durable JS/TS workflows and run them again later; the Router runs saved ones. A workflow runs as plain Node with your access. Adds the Owlto Workflow tab in the right sidebar, where you can also see each workflow’s steps and code and run it yourself.',
  'features.miniappSkill': 'Mini app skill',
  'features.miniappSkillOpen': 'View',
  'features.miniappSkillMissing': 'Could not read the mini app skill.',
  'singleThread.conversation': 'General',
  'singleThread.send': 'Send',
  'singleThread.toBottom': 'Scroll to bottom',
  'singleThread.placeholder': 'Ask anything. Each message goes to the thread it belongs to.',
  'channels.title': 'Channels',
  'channels.new': 'New channel',
  'channels.newOn': 'New channel on {{name}}',
  'channels.fold': 'Hide channels on {{name}}',
  'channels.unfold': 'Show channels on {{name}}',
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
  'features.hideThreads': '隐藏「对话」',
  'features.hideThreadsHelp':
    '从侧边栏去掉「对话」和新建对话的按钮，只在综合和频道里写，每条消息会自动进入它所属的对话。已有的对话会保留。',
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
  'features.goals': '启用频道目标',
  'features.goalsHelp':
    '频道 agent 起草目标和任务，你点开始后由它跟进。打开后频道里会出现目标面板。',
  'features.workflows': '启用 Owlto Workflow',
  'features.workflowsHelp':
    '所有 worker 不论权限，都可以写可持久运行的 JS/TS workflow，之后再次运行；Router 可以运行已保存的 workflow。workflow 以普通 Node 运行，拥有你的权限。打开后右侧栏会出现「Owlto Workflow」标签，你也可以在里面查看每个 workflow 的步骤和代码，并自己运行。',
  'features.miniappSkill': '小应用技能',
  'features.miniappSkillOpen': '查看',
  'features.miniappSkillMissing': '读不到小应用技能。',
  'singleThread.conversation': '综合',
  'singleThread.send': '发送',
  'singleThread.toBottom': '回到底部',
  'singleThread.placeholder': '想做什么都可以说，每条消息会进到它所属的 thread',
  'channels.title': '频道',
  'channels.new': '新建频道',
  'channels.newOn': '在 {{name}} 上新建频道',
  'channels.fold': '收起 {{name}} 的频道',
  'channels.unfold': '展开 {{name}} 的频道',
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
