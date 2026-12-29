export const workflowsEn = {
  'workflows.title': 'Reusable flows',
  'workflows.list': 'Reusable flows',
  'workflows.loading': 'Loading reusable flows…',
  'workflows.failed': 'Owlto could not read your reusable flows.',
  'workflows.empty':
    'No reusable flows yet. Ask an agent with full access to save one, for example "save this as a reusable flow I can run every week".',
  'workflows.note':
    'Agents save these scripts and run them again. Runs keep going across restarts and report back to the thread that started them.',
  'workflows.version': 'v{{version}}',
  'workflows.updated': 'Updated {{time}}',
  'workflows.active_one': '{{count}} running',
  'workflows.active_other': '{{count}} running',
  'workflows.neverRun': 'Not run yet',
  'workflows.recentRuns': 'Recent runs',
  'workflows.more': 'More actions',
  'workflows.delete': 'Delete',
  'workflows.confirmDelete': 'Delete it and its runs?',
  'workflows.status.queued': 'Queued',
  'workflows.status.running': 'Running',
  'workflows.status.paused': 'Paused',
  'workflows.status.errored': 'Failed',
  'workflows.status.terminated': 'Stopped',
  'workflows.status.complete': 'Done',
  'workflows.status.waiting': 'Waiting',
  'workflows.status.waitingForPause': 'Pausing'
}

export const workflowsZh: Record<keyof typeof workflowsEn, string> = {
  'workflows.title': '可复用流程',
  'workflows.list': '可复用流程',
  'workflows.loading': '正在读取可复用流程…',
  'workflows.failed': 'Owlto 读取不到你的可复用流程。',
  'workflows.empty':
    '还没有可复用流程。让有完整权限的 agent 保存一个，比如说“把这个存成每周都能跑的可复用流程”。',
  'workflows.note':
    'Agent 保存这些脚本，之后可以再次运行。运行在重启后会接着跑，结束时会回到启动它的对话。',
  'workflows.version': 'v{{version}}',
  'workflows.updated': '更新于 {{time}}',
  'workflows.active_one': '{{count}} 个运行中',
  'workflows.active_other': '{{count}} 个运行中',
  'workflows.neverRun': '还没运行过',
  'workflows.recentRuns': '最近运行',
  'workflows.more': '更多操作',
  'workflows.delete': '删除',
  'workflows.confirmDelete': '确定删除它和所有运行记录？',
  'workflows.status.queued': '排队中',
  'workflows.status.running': '运行中',
  'workflows.status.paused': '已暂停',
  'workflows.status.errored': '失败',
  'workflows.status.terminated': '已停止',
  'workflows.status.complete': '完成',
  'workflows.status.waiting': '等待中',
  'workflows.status.waitingForPause': '暂停中'
}
