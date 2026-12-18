/** Copy for the right sidebar's file viewer and the file links that open it. */
export const filesEn = {
  'files.openLabel': 'Open {{path}} in the file viewer',
  'files.empty': 'Click a file in a message to view it here.',
  'files.loading': 'Reading file…',
  'files.missing': 'This file was not found.',
  'files.outside': 'Only files in your projects, Workspace, and worker folders can be shown here.',
  'files.unreadable':
    'Owlto could not read this file. Check that you have permission to open it, or reload if it was changing.',
  'files.unlisted':
    'Owlto does not list folders in task previews. Open the files in it from the worker’s report.',
  'files.binary': 'This file can’t be previewed. Open it in another app instead.',
  'files.truncated': 'Showing the first 1 MB of {{size}}.',
  'files.emptyFolder': 'This folder is empty.',
  'files.folderTruncated': 'Showing the first 500 items.',
  'files.reload': 'Reload',
  'files.copyPath': 'Copy path',
  'files.close': 'Close {{name}}',
  'files.more': 'More',
  'files.reveal': 'Show in {{app}}',
  'files.showSource': 'Show source',
  'files.showPreview': 'Show preview',
  'files.viewMode': 'View',
  'files.previewMode': 'Preview',
  'files.sourceMode': 'Source',
  'files.previewFrame': 'Preview: {{title}}',
  'files.previewLoading': 'Loading preview…',
  'files.previewEmpty': 'This preview is empty.',
  'files.previewRemote': 'Previews render only on the Mac that ran the task. Showing the source.',
  'files.previewTooLarge':
    'This preview is now larger than {{size}}, the most Owlto renders. Ask the worker to make it smaller.'
}
export const filesZh: Record<keyof typeof filesEn, string> = {
  'files.openLabel': '在文件查看器中打开 {{path}}',
  'files.empty': '点击消息里的文件，在这里查看。',
  'files.loading': '正在读取文件…',
  'files.missing': '没有找到这个文件。',
  'files.outside': '这里只能查看项目、Workspace 和 Worker 目录里的文件。',
  'files.unreadable':
    'Owlto 无法读取这个文件。请检查是否有权限打开它；如果文件正在变化，可以重新读取。',
  'files.unlisted': 'Owlto 不列出任务预览里的文件夹。请从 Worker 的汇报里打开其中的文件。',
  'files.binary': '这个文件无法预览，可以用其他应用打开。',
  'files.truncated': '文件共 {{size}}，只显示前 1 MB。',
  'files.emptyFolder': '这个文件夹是空的。',
  'files.folderTruncated': '只显示前 500 项。',
  'files.reload': '重新读取',
  'files.copyPath': '复制路径',
  'files.close': '关闭 {{name}}',
  'files.more': '更多',
  'files.reveal': '在 {{app}} 中显示',
  'files.showSource': '查看源码',
  'files.showPreview': '查看预览',
  'files.viewMode': '查看方式',
  'files.previewMode': '预览',
  'files.sourceMode': '原始内容',
  'files.previewFrame': '预览：{{title}}',
  'files.previewLoading': '正在加载预览…',
  'files.previewEmpty': '这个预览是空的。',
  'files.previewRemote': '预览只能在运行任务的 Mac 上显示，这里显示原始内容。',
  'files.previewTooLarge':
    '这个预览已超过 {{size}}，超出 Owlto 能显示的上限。请让 Worker 把它做小一些。'
}
