import type { RightPanel } from '@owlto/sdk/shared/app'

/**
 * One open tab of the right sidebar. A list tab shows one of the sidebar's lists; the others
 * show one thing each: a worker's conversation, a note, a file, or a browser page.
 */
export type RightTab =
  | { key: string; kind: 'list'; panel: RightPanel }
  | { key: string; kind: 'worker'; workerId: string; device: string | null }
  | { key: string; kind: 'note'; cardId: string }
  | { key: string; kind: 'file'; fileId: number }
  | { key: string; kind: 'web'; tabId: string }
  | { key: string; kind: 'launcher' }

export type RightTabsState = { tabs: RightTab[]; active: string | null }

export const listKey = (panel: RightPanel) => `list:${panel}`
export const workerKey = (workerId: string, device: string | null) =>
  `worker:${device ?? 'local'}:${workerId}`
export const noteKey = (cardId: string) => `note:${cardId}`
export const fileKey = (fileId: number) => `file:${fileId}`
export const webKey = (tabId: string) => `web:${tabId}`

/**
 * Opens a tab: one already open is only shown, a new one goes right after the shown tab, or
 * at the end when none shows.
 */
export function openTab(state: RightTabsState, tab: RightTab, show = true): RightTabsState {
  if (state.tabs.some((t) => t.key === tab.key)) return show ? { ...state, active: tab.key } : state
  const at = state.tabs.findIndex((t) => t.key === state.active)
  const tabs = [...state.tabs]
  tabs.splice(at < 0 ? tabs.length : at + 1, 0, tab)
  return { tabs, active: show || state.active === null ? tab.key : state.active }
}

/** Puts `tab` where the tab `key` is, keeping its place in the row; shows it if that one showed. */
export function replaceTab(state: RightTabsState, key: string, tab: RightTab): RightTabsState {
  const at = state.tabs.findIndex((t) => t.key === key)
  if (at < 0) return openTab(state, tab)
  const tabs = state.tabs.filter((t, i) => i === at || t.key !== tab.key)
  const index = tabs.findIndex((t) => t.key === key)
  tabs[index] = tab
  return { tabs, active: state.active === key ? tab.key : state.active }
}

/** Closes tabs; when the shown one closes, its right neighbor shows, else its left one. */
export function closeTabs(state: RightTabsState, keys: ReadonlySet<string>): RightTabsState {
  const tabs = state.tabs.filter((t) => !keys.has(t.key))
  if (tabs.length === state.tabs.length) return state
  if (state.active === null || !keys.has(state.active)) return { tabs, active: state.active }
  const at = state.tabs.findIndex((t) => t.key === state.active)
  const right = state.tabs.slice(at + 1).find((t) => !keys.has(t.key))
  const left = state.tabs
    .slice(0, at)
    .reverse()
    .find((t) => !keys.has(t.key))
  return { tabs, active: (right ?? left)?.key ?? null }
}

/** Every tab but `key`. */
export const otherKeys = (state: RightTabsState, key: string) =>
  new Set(state.tabs.filter((t) => t.key !== key).map((t) => t.key))

/** The tabs right of `key`. */
export function keysRightOf(state: RightTabsState, key: string): Set<string> {
  const at = state.tabs.findIndex((t) => t.key === key)
  return new Set(at < 0 ? [] : state.tabs.slice(at + 1).map((t) => t.key))
}

/** Moves the tab `key` so it sits at `index` of the row once moved. */
export function moveTab(state: RightTabsState, key: string, index: number): RightTabsState {
  const from = state.tabs.findIndex((t) => t.key === key)
  if (from < 0) return state
  const tabs = [...state.tabs]
  const [tab] = tabs.splice(from, 1)
  const to = Math.max(0, Math.min(index, tabs.length))
  if (to === from) return state
  tabs.splice(to, 0, tab)
  return { ...state, tabs }
}

/** Widths of the tab row, in CSS pixels. */
export const TAB_ROW = {
  /** A tab that shows its title never gets narrower than this. */
  minTitled: 96,
  /** The shown tab in a crowded row. */
  active: 168,
  /** The widest the shown tab gets while every tab shows its title (`.right-tab[data-active]`). */
  activeTitled: 220,
  /** A tab shown as its icon only. */
  icon: 32,
  gap: 2,
  /** The new-tab button, and the menu of every tab when some don't fit. */
  button: 30
}

/**
 * How the row lays out in `width` pixels: every tab with its title when they fit; else the
 * shown tab with its title and the rest as icons; and when even the icons don't fit, the
 * ones nearest the shown tab, with the rest left to the menu of every tab.
 */
export function fitTabs(
  count: number,
  activeIndex: number,
  width: number
): { titled: boolean; visible: { from: number; to: number }; menu: boolean } {
  const all = { from: 0, to: count }
  const plus = TAB_ROW.button + TAB_ROW.gap
  // The shown tab sizes to its title up to `activeTitled` and the rest never shrink below
  // `minTitled`, so reserve both or the last tab slides under the new-tab button.
  const titledWidth =
    activeIndex < 0
      ? count * (TAB_ROW.minTitled + TAB_ROW.gap)
      : (count - 1) * (TAB_ROW.minTitled + TAB_ROW.gap) + TAB_ROW.activeTitled + TAB_ROW.gap
  if (titledWidth + plus <= width) return { titled: true, visible: all, menu: false }
  const others = count - (activeIndex < 0 ? 0 : 1)
  const shown = activeIndex < 0 ? 0 : TAB_ROW.active + TAB_ROW.gap
  if (shown + others * (TAB_ROW.icon + TAB_ROW.gap) + plus <= width)
    return { titled: false, visible: all, menu: false }
  const room = Math.max(0, width - shown - 2 * plus)
  const fit = Math.floor(room / (TAB_ROW.icon + TAB_ROW.gap)) + (activeIndex < 0 ? 0 : 1)
  const at = Math.max(0, activeIndex)
  let from = Math.max(0, at - Math.floor((fit - 1) / 2))
  const to = Math.min(count, from + Math.max(1, fit))
  from = Math.max(0, to - Math.max(1, fit))
  return { titled: false, visible: { from, to }, menu: true }
}
