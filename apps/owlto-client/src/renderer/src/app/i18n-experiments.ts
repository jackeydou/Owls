/** Copy for the Experiments settings page. */
export const experimentsEn = {
  'experiments.title': 'Experiments',
  'experiments.body':
    'Features still being tried out. They are off until you turn them on, and may change or go away.',
  'experiments.manualDreaming': 'Sort a thread into memory by hand',
  'experiments.manualDreamingHelp':
    'Adds a button to the top right of each thread. Click it to sort that thread into memory now; the thread waits until it is done.',
  'experiments.learnOff': 'Turn on Learn from threads in Memory to use this.',
  'experiments.miniapps': 'Mini apps',
  'experiments.miniappsHelp':
    'Ask the Router for a small app, such as an English grammar helper, and use it in its own window. Adds the Apps project and a Mini apps tab in the right sidebar. Apps can use AI on your agent after you allow it.'
}

export const experimentsZh: Record<keyof typeof experimentsEn, string> = {
  'experiments.title': '实验功能',
  'experiments.body': '还在试验中的功能。默认关闭，以后可能会调整或移除。',
  'experiments.manualDreaming': '手动整理记忆',
  'experiments.manualDreamingHelp':
    '在对话右上角加一个按钮，点击后立即把这段对话整理进记忆，整理完成前对话暂时不能输入。',
  'experiments.learnOff': '需要先在「记忆」中打开「从对话中整理记忆」。',
  'experiments.miniapps': '小应用',
  'experiments.miniappsHelp':
    '让 Router 帮你做一个小应用，比如英语语法助手，并在单独的窗口里使用。打开后会出现 Apps 项目和右侧栏的「小应用」标签。经你允许后，小应用可以通过你的 agent 使用 AI。'
}
