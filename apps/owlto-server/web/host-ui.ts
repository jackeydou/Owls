import type { DirectoryListing, UiRequest } from '@owlto/sdk/client/wire.js'
import i18next from 'i18next'
import type { WebTransport } from './transport.js'

const STRINGS = {
  en: {
    pickFolder: 'Choose a folder on the server',
    pickFile: 'Choose a file on the server',
    up: 'Up',
    choose: 'Choose',
    chooseThis: 'Choose this folder',
    cancel: 'Cancel',
    openLink: 'Open this link to continue',
    open: 'Open',
    close: 'Close',
    empty: 'Nothing here',
    offline: 'Reconnecting to the server…'
  },
  'zh-CN': {
    pickFolder: '选择服务器上的文件夹',
    pickFile: '选择服务器上的文件',
    up: '上一级',
    choose: '选择',
    chooseThis: '选择这个文件夹',
    cancel: '取消',
    openLink: '打开这个链接继续',
    open: '打开',
    close: '关闭',
    empty: '这里是空的',
    offline: '正在重新连接服务器…'
  }
} as const

type Key = keyof (typeof STRINGS)['en']
const t = (key: Key) => (i18next.language?.startsWith('zh') ? STRINGS['zh-CN'] : STRINGS.en)[key]

const PANEL_STYLE = [
  'position:fixed',
  'inset:0',
  'z-index:2147483000',
  'display:flex',
  'align-items:center',
  'justify-content:center',
  'background:rgb(0 0 0 / 0.35)',
  '-webkit-app-region:no-drag'
].join(';')
const CARD_STYLE = [
  'width:min(560px,92vw)',
  'max-height:80vh',
  'display:flex',
  'flex-direction:column',
  'gap:10px',
  'padding:16px',
  'border-radius:10px',
  'border:1px solid var(--color-border)',
  'background:var(--color-background)',
  'color:var(--color-foreground)',
  'font:14px system-ui,sans-serif',
  'box-shadow:0 12px 40px rgb(0 0 0 / 0.25)'
].join(';')
const BUTTON_STYLE =
  'padding:6px 12px;border-radius:6px;border:1px solid var(--color-border);background:transparent;color:inherit;cursor:pointer'

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  style: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.style.cssText = style
  if (text !== undefined) node.textContent = text
  return node
}

function button(text: string, primary = false): HTMLButtonElement {
  const node = element(
    'button',
    primary
      ? `${BUTTON_STYLE};background:var(--color-foreground);color:var(--color-background)`
      : BUTTON_STYLE,
    text
  )
  node.type = 'button'
  return node
}

/** A modal card; `done` removes it. */
function modal(): { card: HTMLDivElement; done: () => void } {
  const overlay = element('div', PANEL_STYLE)
  const card = element('div', CARD_STYLE)
  overlay.append(card)
  document.body.append(overlay)
  return { card, done: () => overlay.remove() }
}

/** Browses the server's disk, since a browser's own picker only sees this computer. */
function pickPath(transport: WebTransport, start: string, files: boolean): Promise<string | null> {
  return new Promise((resolve) => {
    const { card, done } = modal()
    const finish = (value: string | null) => {
      document.removeEventListener('keydown', onKey)
      done()
      resolve(value)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finish(null)
    }
    document.addEventListener('keydown', onKey)
    const title = element('div', 'font-weight:600', files ? t('pickFile') : t('pickFolder'))
    const pathRow = element('div', 'display:flex;gap:8px;align-items:center')
    const up = button(t('up'))
    const path = element(
      'input',
      `${BUTTON_STYLE};flex:1;cursor:text;font:12px ui-monospace,monospace`
    )
    pathRow.append(up, path)
    const list = element(
      'div',
      'flex:1;min-height:200px;overflow:auto;border:1px solid var(--color-border);border-radius:6px'
    )
    const footer = element('div', 'display:flex;gap:8px;justify-content:flex-end')
    const cancel = button(t('cancel'))
    const choose = button(files ? t('choose') : t('chooseThis'), true)
    footer.append(cancel, choose)
    card.append(title, pathRow, list, footer)

    let current: DirectoryListing | null = null
    let selectedFile: string | null = null
    const load = async (target: string) => {
      const reply = await transport.call<DirectoryListing>('server-list-dir', {
        path: target,
        files
      })
      if (!reply.ok) {
        path.value = target
        list.textContent = reply.error.message
        return
      }
      current = reply.value
      selectedFile = null
      choose.disabled = files
      path.value = current.path
      up.disabled = current.parent === null
      list.replaceChildren()
      if (!current.entries.length)
        list.append(element('div', 'padding:10px;opacity:0.6', t('empty')))
      for (const entry of current.entries) {
        const row = element(
          'div',
          'padding:6px 10px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis',
          `${entry.kind === 'folder' ? '📁' : '📄'} ${entry.name}`
        )
        const full = `${current.path.replace(/\/$/, '')}/${entry.name}`
        row.onclick = () => {
          if (entry.kind === 'folder') {
            void load(full)
            return
          }
          selectedFile = full
          choose.disabled = false
          for (const other of list.children) (other as HTMLElement).style.background = ''
          row.style.background = 'var(--color-sidebar-active, rgb(0 0 0 / 0.08))'
        }
        if (entry.kind === 'file') row.ondblclick = () => finish(full)
        list.append(row)
      }
    }
    up.onclick = () => {
      if (current?.parent) void load(current.parent)
    }
    path.onkeydown = (event) => {
      if (event.key === 'Enter') void load(path.value)
    }
    cancel.onclick = () => finish(null)
    choose.onclick = () => finish(files ? selectedFile : (current?.path ?? null))
    void load(start)
  })
}

/** A link the server wants opened, such as a sign-in page; a click opens it, so no popup blocker. */
function offerLink(url: string): Promise<null> {
  return new Promise((resolve) => {
    const { card, done } = modal()
    const finish = () => {
      done()
      resolve(null)
    }
    const link = element('a', 'word-break:break-all;color:inherit', url)
    link.href = url
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    const footer = element('div', 'display:flex;gap:8px;justify-content:flex-end')
    const close = button(t('close'))
    const open = button(t('open'), true)
    close.onclick = finish
    open.onclick = () => {
      window.open(url, '_blank', 'noopener,noreferrer')
      finish()
    }
    footer.append(close, open)
    card.append(element('div', 'font-weight:600', t('openLink')), link, footer)
  })
}

function download(name: string, text: string): boolean {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return true
}

/** Answers what the server asks this tab: native dialogs on the Mac, plain web UI here. */
export function webHostUi(transport: () => WebTransport) {
  return async (request: UiRequest): Promise<unknown> => {
    switch (request.kind) {
      case 'confirm': {
        const { message, detail } = request.request
        return window.confirm(detail ? `${message}\n\n${detail}` : message)
      }
      case 'pick-folder':
        return pickPath(transport(), request.defaultPath, false)
      case 'pick-file':
        return pickPath(transport(), request.defaultPath, true)
      case 'save-text':
        return download(request.defaultName, request.text)
      case 'open-url':
        return offerLink(request.url)
    }
  }
}

/** A thin bar while the link to the server is down. */
export function showConnection(transport: WebTransport): void {
  const bar = element(
    'div',
    'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483000;padding:6px 12px;border-radius:999px;background:var(--color-foreground);color:var(--color-background);font:12px system-ui;display:none',
    ''
  )
  document.body.append(bar)
  transport.onConnection((connected) => {
    bar.textContent = t('offline')
    bar.style.display = connected ? 'none' : 'block'
  })
}
