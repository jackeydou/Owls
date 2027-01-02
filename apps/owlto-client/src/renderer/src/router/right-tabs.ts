import type { RightPanel, RightTabs, SavedRightTab } from '@owlto/sdk/shared/app'
import { SAVED_RIGHT_TAB_LIMIT } from '@owlto/sdk/shared/app'
import { create } from 'zustand'
import { useAppStore } from '../app/store'
import { browserActions, useBrowserStore } from '../browser/store'
import { NEW_CARD, useCardsStore } from '../cards/store'
import { useFilesStore } from '../files/store'
import { viewingDevice } from '../remote/viewing'
import { useRightReveal } from './right-reveal'
import {
  closeTabs,
  fileKey,
  listKey,
  moveTab,
  noteKey,
  openTab,
  type RightTab,
  type RightTabsState,
  replaceTab,
  webKey,
  workerKey
} from './right-tab-list'
import { useRouterStore } from './store'

/**
 * The right sidebar's tabs. Each kind keeps its content in its own store (the router's worker
 * panel, the open note, the file viewer, main's browser tabs); this store keeps the row and
 * which tab shows, and points those stores at the shown tab.
 */
export const useRightTabs = create<RightTabsState>(() => ({ tabs: [], active: null }))

let launchers = 0

const current = () => useRightTabs.getState()

/** Points the content stores at the tab that shows, so only one worker or note is open. */
function follow(tab: RightTab | undefined) {
  const router = useRouterStore.getState()
  const panel = router.panel
  if (tab?.kind === 'worker') {
    if (
      panel?.kind !== 'worker' ||
      panel.workerId !== tab.workerId ||
      (panel.device ?? viewingDevice()) !== tab.device
    )
      router.showPanel({ kind: 'worker', workerId: tab.workerId, device: tab.device })
  } else if (panel?.kind === 'worker') router.showPanel(null)
  const cards = useCardsStore.getState()
  if (tab?.kind === 'note') {
    if (cards.openCardId !== tab.cardId) cards.openCard(tab.cardId)
  } else if (cards.openCardId) cards.openCard(null)
  if (tab?.kind === 'file' && useFilesStore.getState().activeId !== tab.fileId)
    useFilesStore.getState().activate(tab.fileId)
  if (tab?.kind === 'web' && useBrowserStore.getState().activeId !== tab.tabId)
    void browserActions.activate(tab.tabId)
}

function commit(next: RightTabsState, reveal = true) {
  const before = current()
  if (next === before) {
    if (reveal) useAppStore.getState().openRightSidebar()
    return
  }
  useRightTabs.setState(next)
  if (next.active !== before.active) follow(next.tabs.find((t) => t.key === next.active))
  if (reveal && next.active !== null) useAppStore.getState().openRightSidebar()
}

/** Closes the content behind tabs that leave the row, when it lives on past them. */
function release(tabs: RightTab[]) {
  for (const tab of tabs) {
    if (tab.kind === 'file') useFilesStore.getState().close(tab.fileId)
    if (tab.kind === 'web') void browserActions.close(tab.tabId)
  }
}

export const rightTabActions = {
  show: (key: string) => commit({ ...current(), active: key }),
  close: (keys: ReadonlySet<string>) => {
    const state = current()
    commit(closeTabs(state, keys), false)
    release(state.tabs.filter((t) => keys.has(t.key)))
  },
  move: (key: string, index: number) => commit(moveTab(current(), key, index), false),
  /** A new tab that offers every kind of tab, like a browser's new tab page. */
  openLauncher: () => commit(openTab(current(), { key: `new:${++launchers}`, kind: 'launcher' })),
  /**
   * Opens one of the sidebar's lists: in the launcher tab `from` when given, else as its own
   * tab. A list already open elsewhere is shown and the launcher closes.
   */
  openList: (panel: RightPanel, from?: string) => {
    const state = current()
    const tab: RightTab = { key: listKey(panel), kind: 'list', panel }
    if (!from) return commit(openTab(state, tab))
    if (state.tabs.some((t) => t.key === tab.key))
      return commit(closeTabs({ ...state, active: tab.key }, new Set([from])))
    commit(replaceTab(state, from, tab))
  }
}

/** The list tabs of features turned off, and every note while Notes is off. */
function hidden(tab: RightTab): boolean {
  const { features } = useAppStore.getState().settings
  if (tab.kind === 'note') return !features.notes
  if (tab.kind !== 'list') return false
  if (tab.panel === 'cards') return !features.notes
  if (tab.panel === 'miniapps') return !features.miniapps
  if (tab.panel === 'workflows') return !features.workflows
  return false
}

/** The tabs to keep for the next launch: browser pages, launchers, and unsaved notes go. */
function saved(state: RightTabsState): RightTabs {
  const files = useFilesStore.getState().tabs
  const kept: { key: string; tab: SavedRightTab }[] = []
  for (const tab of state.tabs) {
    if (tab.kind === 'list') kept.push({ key: tab.key, tab: { kind: 'list', panel: tab.panel } })
    if (tab.kind === 'worker')
      kept.push({
        key: tab.key,
        tab: { kind: 'worker', workerId: tab.workerId, device: tab.device }
      })
    if (tab.kind === 'note' && tab.cardId !== NEW_CARD)
      kept.push({ key: tab.key, tab: { kind: 'note', cardId: tab.cardId } })
    if (tab.kind === 'file') {
      const file = files.find((f) => f.id === tab.fileId)
      if (file)
        kept.push({
          key: tab.key,
          tab: { kind: 'file', target: file.target, device: file.device }
        })
    }
  }
  const last = kept.slice(-SAVED_RIGHT_TAB_LIMIT)
  const active = last.findIndex((k) => k.key === state.active)
  return { tabs: last.map((k) => k.tab), active: active < 0 ? null : active }
}

/** Reopens the tabs saved at the last launch. */
function restore(rightTabs: RightTabs) {
  const tabs: RightTab[] = []
  for (const tab of rightTabs.tabs) {
    if (tab.kind === 'list') tabs.push({ key: listKey(tab.panel), kind: 'list', panel: tab.panel })
    if (tab.kind === 'worker') tabs.push({ key: workerKey(tab.workerId, tab.device), ...tab })
    if (tab.kind === 'note') tabs.push({ key: noteKey(tab.cardId), ...tab })
    if (tab.kind === 'file') {
      const fileId = useFilesStore.getState().restore(tab.target, tab.device)
      tabs.push({ key: fileKey(fileId), kind: 'file', fileId })
    }
  }
  const unique = tabs.filter(
    (tab, i) => !hidden(tab) && tabs.findIndex((t) => t.key === tab.key) === i
  )
  const active = rightTabs.active === null ? null : (tabs[rightTabs.active]?.key ?? null)
  const state = { tabs: unique, active: unique.some((t) => t.key === active) ? active : null }
  useRightTabs.setState(state)
  follow(state.tabs.find((t) => t.key === state.active))
}

/**
 * Keeps the tabs in step with what opens and closes elsewhere for as long as the shell is
 * mounted, and saves them for the next launch.
 */
export function watchRightTabs(): () => void {
  restore(useAppStore.getState().settings.layout.rightTabs)
  const offs: (() => void)[] = []
  // A worker opened anywhere (its line in a thread, the Projects list, the Overview) gets a tab.
  offs.push(
    useRouterStore.subscribe((state, prev) => {
      const panel = state.panel
      if (panel?.kind === 'worker' && panel !== prev.panel) {
        const device = panel.device === undefined ? viewingDevice() : panel.device
        commit(
          openTab(current(), {
            key: workerKey(panel.workerId, device),
            kind: 'worker',
            workerId: panel.workerId,
            device
          })
        )
      }
      if (state.workers === prev.workers) return
      // A worker removed, or gone with its thread, closes its tab; a device switch empties the
      // list on its way to the next device's, and closes nothing.
      const shown = viewingDevice()
      const live = new Map(state.workers.map((w) => [w.id, w]))
      const gone = new Set(
        current()
          .tabs.filter(
            (t) =>
              t.kind === 'worker' &&
              t.device === shown &&
              (live.get(t.workerId)?.status === 'removed' ||
                (state.workers.length > 0 &&
                  !live.has(t.workerId) &&
                  prev.workers.some((w) => w.id === t.workerId)))
          )
          .map((t) => t.key)
      )
      if (gone.size) commit(closeTabs(current(), gone), false)
    })
  )
  // A note opened anywhere gets a tab; a link or Back inside a note stays in its tab.
  offs.push(
    useCardsStore.subscribe((state, prev) => {
      if (state.status === 'ready' && state.cards !== prev.cards) {
        const live = new Set(state.cards.map((c) => c.id))
        const gone = new Set(
          current()
            .tabs.filter((t) => t.kind === 'note' && t.cardId !== NEW_CARD && !live.has(t.cardId))
            .map((t) => t.key)
        )
        if (gone.size) commit(closeTabs(current(), gone), false)
      }
      const cardId = state.openCardId
      if (!cardId || (cardId === prev.openCardId && state.editorSession === prev.editorSession))
        return
      const tab: RightTab = { key: noteKey(cardId), kind: 'note', cardId }
      const shown = current().tabs.find((t) => t.key === current().active)
      if (state.navigation !== 'open' && shown?.kind === 'note')
        return commit(replaceTab(current(), shown.key, tab))
      commit(openTab(current(), tab))
    })
  )
  // Each open file is a tab. A file opened while the File viewer's empty tab shows takes its place.
  offs.push(
    useFilesStore.subscribe((state, prev) => {
      if (state.tabs === prev.tabs) return
      const ids = new Set(state.tabs.map((f) => f.id))
      const gone = new Set(
        current()
          .tabs.filter((t) => t.kind === 'file' && !ids.has(t.fileId))
          .map((t) => t.key)
      )
      if (gone.size) commit(closeTabs(current(), gone), false)
      const known = new Set(prev.tabs.map((f) => f.id))
      for (const file of state.tabs) {
        if (known.has(file.id) || current().tabs.some((t) => t.key === fileKey(file.id))) continue
        const tab: RightTab = { key: fileKey(file.id), kind: 'file', fileId: file.id }
        const empty = current().active === listKey('files') ? listKey('files') : null
        commit(empty ? replaceTab(current(), empty, tab) : openTab(current(), tab, false), false)
      }
    })
  )
  // Each browser page is a tab, kept in step with main's tabs. The user's new page shows; an
  // agent's opens beside the others without taking the front.
  offs.push(
    useBrowserStore.subscribe((state, prev) => {
      if (state.tabs !== prev.tabs) {
        const ids = new Set(state.tabs.map((b) => b.id))
        const gone = new Set(
          current()
            .tabs.filter((t) => t.kind === 'web' && !ids.has(t.tabId))
            .map((t) => t.key)
        )
        if (gone.size) commit(closeTabs(current(), gone), false)
        const known = new Set(prev.tabs.map((b) => b.id))
        for (const page of state.tabs) {
          if (known.has(page.id) || current().tabs.some((t) => t.key === webKey(page.id))) continue
          const tab: RightTab = { key: webKey(page.id), kind: 'web', tabId: page.id }
          const empty = current().active === listKey('browser') ? listKey('browser') : null
          if (empty) commit(replaceTab(current(), empty, tab), false)
          else commit(openTab(current(), tab, page.owner.kind === 'user'), false)
        }
      }
      // Main moving to another page while a page shows brings that page's tab forward.
      const shown = current().tabs.find((t) => t.key === current().active)
      if (state.activeId && state.activeId !== prev.activeId && shown?.kind === 'web')
        commit({ ...current(), active: webKey(state.activeId) }, false)
    })
  )
  offs.push(
    useRightReveal.subscribe((state, prev) => {
      const request = state.request
      if (!request || state.seq === prev.seq) return
      if (request.kind === 'list') return rightTabActions.openList(request.panel)
      if (request.kind === 'web') return commit(openTab(current(), webTab(request.tabId)))
      const fileId = useFilesStore.getState().activeId
      if (fileId !== null)
        commit(openTab(current(), { key: fileKey(fileId), kind: 'file', fileId }))
    })
  )
  // Turning a feature off closes its tabs.
  offs.push(
    useAppStore.subscribe((state, prev) => {
      if (state.settings.features === prev.settings.features) return
      const off = new Set(
        current()
          .tabs.filter(hidden)
          .map((t) => t.key)
      )
      if (off.size) commit(closeTabs(current(), off), false)
    })
  )
  let timer: ReturnType<typeof setTimeout> | null = null
  offs.push(
    useRightTabs.subscribe(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        useAppStore.getState().saveRightTabs(saved(current()))
      }, 300)
    })
  )
  return () => {
    if (timer) clearTimeout(timer)
    for (const off of offs) off()
  }
}

const webTab = (tabId: string): RightTab => ({ key: webKey(tabId), kind: 'web', tabId })
