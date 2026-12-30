import type { RightPanel } from '@owlto/sdk/shared/app'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  AutomationIcon,
  CardsIcon,
  ChevronDownIcon,
  CircleDashedIcon,
  FileCodeIcon,
  FlowIcon,
  FolderIcon,
  GlobeIcon,
  MiniappIcon,
  PlusIcon,
  SearchIcon,
  SmartphoneIcon,
  XIcon
} from '@renderer/components/ui/icons'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@renderer/components/ui/menu'
import { AnchoredPopover } from '@renderer/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import {
  type DragEvent,
  type MouseEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'
import { AppStoreTabIcon, useAppStoreTabVisible } from '../app-store/AppStorePane'
import { OwnerMark } from '../browser/BrowserPane'
import { browserActions, tabNeed, useBrowserStore } from '../browser/store'
import { NEW_CARD, useCardsStore } from '../cards/store'
import { tabName } from '../files/FileViewer'
import { useFilesStore } from '../files/store'
import { workerTitle } from './activity'
import { useTabWorker } from './panel-worker'
import { fitTabs, keysRightOf, otherKeys, type RightTab, TAB_ROW } from './right-tab-list'
import { rightTabActions, useRightTabs } from './right-tabs'
import { WorkerAvatar } from './WorkerLink'

const LIST_ICONS: Record<Exclude<RightPanel, 'appStore'>, (size: number) => ReactNode> = {
  projects: (size) => <FolderIcon size={size} />,
  scheduled: (size) => <AutomationIcon size={size} />,
  workflows: (size) => <FlowIcon size={size} />,
  cards: (size) => <CardsIcon size={size} />,
  files: (size) => <FileCodeIcon size={size} />,
  browser: (size) => <GlobeIcon size={size} />,
  simulator: (size) => <SmartphoneIcon size={size} />,
  miniapps: (size) => <MiniappIcon size={size} />
}
const listIcon = (panel: RightPanel, size: number) =>
  panel === 'appStore' ? <AppStoreTabIcon /> : LIST_ICONS[panel](size)

/** A tab's title and icon, and whether what it shows waits on the user. */
function useTabLook(tab: RightTab): { title: string; icon: ReactNode; alert: boolean } {
  const { t } = useTranslation()
  const worker = useTabWorker(
    tab.kind === 'worker' ? tab.workerId : '',
    tab.kind === 'worker' ? tab.device : null
  )
  const note = useCardsStore((s) =>
    tab.kind === 'note' ? s.cards.find((c) => c.id === tab.cardId) : undefined
  )
  const file = useFilesStore((s) =>
    tab.kind === 'file' ? s.tabs.find((f) => f.id === tab.fileId) : undefined
  )
  const page = useBrowserStore((s) =>
    tab.kind === 'web' ? s.tabs.find((b) => b.id === tab.tabId) : undefined
  )
  switch (tab.kind) {
    case 'list':
      return { title: t(`router.panel.${tab.panel}`), icon: listIcon(tab.panel, 16), alert: false }
    case 'worker':
      return {
        title: worker ? workerTitle(worker) : t('rightTabs.workerLoading'),
        icon: worker ? <WorkerAvatar worker={worker} /> : <CircleDashedIcon size={16} />,
        alert: false
      }
    case 'note':
      return {
        title:
          tab.cardId === NEW_CARD
            ? t('cards.newNote')
            : note?.title.trim() || t('rightTabs.untitledNote'),
        icon: <CardsIcon size={16} />,
        alert: false
      }
    case 'file':
      return { title: file ? tabName(file) : '', icon: <FileCodeIcon size={16} />, alert: false }
    case 'web':
      return {
        title: page?.title || t('browser.newTab'),
        icon: page ? <OwnerMark tab={page} /> : <GlobeIcon size={16} />,
        alert: Boolean(page && tabNeed(page))
      }
    case 'launcher':
      return { title: t('rightTabs.newTab'), icon: <PlusIcon size={16} />, alert: false }
  }
}

type Point = { x: number; y: number }

/** The drag data type of a tab moved along the row. */
const TAB_DRAG = 'application/x-owlto-right-tab'

function TabChip({
  tab,
  active,
  titled,
  index,
  onMenu
}: {
  tab: RightTab
  active: boolean
  /** Whether the tab shows its title; the shown tab always does. */
  titled: boolean
  index: number
  onMenu(tab: RightTab, point: Point, title: string): void
}) {
  const { t } = useTranslation()
  const { title, icon, alert } = useTabLook(tab)
  const [drop, setDrop] = useState(false)
  const showTitle = titled || active
  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setDrop(false)
    const key = event.dataTransfer.getData(TAB_DRAG)
    if (key && key !== tab.key) rightTabActions.move(key, index)
  }
  const onContextMenu = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault()
    const box = event.currentTarget.getBoundingClientRect()
    const fromKeyboard = event.button !== 2 && event.clientX === 0 && event.clientY === 0
    onMenu(
      tab,
      fromKeyboard ? { x: box.left + 8, y: box.bottom } : { x: event.clientX, y: event.clientY },
      title
    )
  }
  return (
    <div
      className="right-tab"
      data-active={active || undefined}
      data-icon-only={showTitle ? undefined : true}
      data-drop={drop || undefined}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={title}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData(TAB_DRAG, tab.key)
              event.dataTransfer.effectAllowed = 'move'
            }}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(TAB_DRAG)) return
              event.preventDefault()
              setDrop(true)
            }}
            onDragLeave={() => setDrop(false)}
            onDrop={onDrop}
            onContextMenu={onContextMenu}
            onClick={() => rightTabActions.show(tab.key)}
            onAuxClick={(event) => {
              if (event.button === 1) rightTabActions.close(new Set([tab.key]))
            }}
          >
            <span className="right-tab-icon">
              {icon}
              {alert ? (
                <i className="right-tab-alert" role="img" aria-label={t('browser.needsYou')} />
              ) : null}
            </span>
            {showTitle ? <span className="right-tab-title">{title}</span> : null}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{title}</TooltipContent>
      </Tooltip>
      {showTitle ? (
        <IconButton
          size="custom"
          className="right-tab-close"
          label={t('rightTabs.close', { title })}
          icon={<XIcon size={12} />}
          onClick={() => rightTabActions.close(new Set([tab.key]))}
        />
      ) : null}
    </div>
  )
}

/** The right-click menu of a tab, opened where the pointer is. */
function TabMenu({
  menu,
  onClose
}: {
  menu: { tab: RightTab; point: Point; title: string } | null
  onClose(): void
}) {
  const { t } = useTranslation()
  const key = menu?.tab.key ?? ''
  return (
    <Menu open={menu !== null} onOpenChange={(open) => (open ? null : onClose())} modal={false}>
      <MenuTrigger asChild>
        <span
          aria-hidden
          className="thread-menu-anchor"
          style={menu ? { left: menu.point.x, top: menu.point.y } : undefined}
        />
      </MenuTrigger>
      <MenuContent
        align="start"
        side="bottom"
        sideOffset={2}
        className="min-w-[180px]"
        aria-label={t('rightTabs.menu', { title: menu?.title ?? '' })}
      >
        <MenuItem onSelect={() => rightTabActions.close(new Set([key]))}>
          {t('rightTabs.closeTab')}
        </MenuItem>
        <MenuItem onSelect={() => rightTabActions.close(otherKeys(useRightTabs.getState(), key))}>
          {t('rightTabs.closeOthers')}
        </MenuItem>
        <MenuItem onSelect={() => rightTabActions.close(keysRightOf(useRightTabs.getState(), key))}>
          {t('rightTabs.closeRight')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

function AllTabsRow({ tab, active, onPick }: { tab: RightTab; active: boolean; onPick(): void }) {
  const { t } = useTranslation()
  const { title, icon, alert } = useTabLook(tab)
  return (
    <li className="right-all-tab" data-active={active || undefined} data-title={title}>
      <button
        type="button"
        onClick={() => {
          rightTabActions.show(tab.key)
          onPick()
        }}
      >
        <span className="right-tab-icon">
          {icon}
          {alert ? (
            <i className="right-tab-alert" role="img" aria-label={t('browser.needsYou')} />
          ) : null}
        </span>
        <span className="right-tab-title">{title}</span>
      </button>
      <IconButton
        size="custom"
        className="right-tab-close"
        label={t('rightTabs.close', { title })}
        icon={<XIcon size={12} />}
        onClick={() => rightTabActions.close(new Set([tab.key]))}
      />
    </li>
  )
}

/** Every open tab, searchable by title, for when the row can't fit them all. */
function AllTabs({ tabs, active }: { tabs: RightTab[]; active: string | null }) {
  const { t } = useTranslation()
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const list = useRef<HTMLUListElement>(null)
  // Rows hide by their own title, so the search needs no second copy of every title.
  useLayoutEffect(() => {
    const needle = query.trim().toLowerCase()
    let shown = 0
    for (const row of list.current?.querySelectorAll<HTMLElement>('li') ?? []) {
      const hit = !needle || (row.dataset.title ?? '').toLowerCase().includes(needle)
      row.hidden = !hit
      if (hit) shown++
    }
    const empty = list.current?.parentElement?.querySelector<HTMLElement>('.right-all-empty')
    if (empty) empty.hidden = shown > 0
  })
  const close = () => {
    setOpen(false)
    setQuery('')
  }
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className="right-tabs-all"
        aria-label={t('rightTabs.all')}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span>{tabs.length}</span>
        <ChevronDownIcon size={12} />
      </button>
      <AnchoredPopover
        anchor={anchor}
        open={open}
        onClose={close}
        label={t('rightTabs.all')}
        placement="bottom-end"
        className="right-all-tabs"
      >
        <label className="right-all-search">
          <SearchIcon size={14} />
          <input
            data-autofocus
            type="search"
            value={query}
            placeholder={t('rightTabs.search')}
            aria-label={t('rightTabs.search')}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <ul ref={list}>
          {tabs.map((tab) => (
            <AllTabsRow key={tab.key} tab={tab} active={tab.key === active} onPick={close} />
          ))}
        </ul>
        <p className="right-all-empty" hidden>
          {t('rightTabs.noMatch')}
        </p>
      </AnchoredPopover>
    </>
  )
}

/** The sidebar head's tab row, browser style, with the new-tab button after the last tab. */
export function RightTabRow() {
  const { t } = useTranslation()
  const tabs = useRightTabs((s) => s.tabs)
  const active = useRightTabs((s) => s.active)
  const nav = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [menu, setMenu] = useState<{ tab: RightTab; point: Point; title: string } | null>(null)
  useLayoutEffect(() => {
    const node = nav.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(node)
    setWidth(node.getBoundingClientRect().width)
    return () => observer.disconnect()
  }, [])
  const activeIndex = tabs.findIndex((tab) => tab.key === active)
  const fit = fitTabs(tabs.length, activeIndex, width || Number.POSITIVE_INFINITY)
  return (
    <div ref={nav} className="right-tabs">
      <div className="right-tabs-list" role="tablist" aria-label={t('rightTabs.tabs')}>
        {tabs.slice(fit.visible.from, fit.visible.to).map((tab, i) => (
          <TabChip
            key={tab.key}
            tab={tab}
            active={tab.key === active}
            titled={fit.titled}
            index={fit.visible.from + i}
            onMenu={(tab, point, title) => setMenu({ tab, point, title })}
          />
        ))}
      </div>
      <IconButton
        size="custom"
        className="right-tabs-new"
        style={{ width: TAB_ROW.button - 2, height: TAB_ROW.button - 2 }}
        label={t('rightTabs.newTab')}
        tooltip={t('rightTabs.newTab')}
        tooltipSide="bottom"
        icon={<PlusIcon size={15} />}
        onClick={rightTabActions.openLauncher}
      />
      {fit.menu ? <AllTabs tabs={tabs} active={active} /> : null}
      <TabMenu menu={menu} onClose={() => setMenu(null)} />
    </div>
  )
}

/**
 * Every kind of tab, as plain icon-and-label buttons down the middle: the sidebar with no
 * tabs, and a new tab. `from` is the new tab a pick turns into.
 */
export function RightLauncher({ from }: { from?: string }) {
  const { t } = useTranslation()
  const features = useAppStore((s) => s.settings.features)
  const appStore = useAppStoreTabVisible()
  const panels: RightPanel[] = [
    'projects',
    'scheduled',
    ...(features.workflows ? (['workflows'] as const) : []),
    ...(features.notes ? (['cards'] as const) : []),
    'files',
    'browser',
    'simulator',
    ...(features.miniapps ? (['miniapps'] as const) : []),
    ...(appStore ? (['appStore'] as const) : [])
  ]
  return (
    <div className="right-launcher">
      <nav aria-label={t('rightTabs.open')}>
        {panels.map((panel) => (
          <button
            key={panel}
            type="button"
            className="right-launcher-item"
            onClick={() => {
              rightTabActions.openList(panel, from)
              // A browser tab is a page, so picking the browser opens one.
              if (panel === 'browser') void browserActions.newTab()
            }}
          >
            <span className="right-launcher-icon">{listIcon(panel, 18)}</span>
            <span>{t(`router.panel.${panel}`)}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
