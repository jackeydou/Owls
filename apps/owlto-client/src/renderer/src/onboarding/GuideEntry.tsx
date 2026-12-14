import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { AnchoredPopover } from '@renderer/components/ui/popover'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../app/store'

function GuideIcon() {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      width="18"
      height="18"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={16 / 18}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g>
        <path d="M8 4.5 C6.5 3.25 4.25 3 2 3.5 V12.5 C4.25 12 6.5 12.25 8 13.5 Z" />
        <path d="M8 4.5 C9.5 3.25 11.75 3 14 3.5 V12.5 C11.75 12 9.5 12.25 8 13.5 Z" />
        <circle cx="5" cy="8" r="1.5" />
      </g>
    </svg>
  )
}

export function GuideEntry() {
  const { t } = useTranslation()
  const show = useAppStore((s) => s.showGuide)
  const update = useAppStore((s) => s.updateGuide)
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState<'hover' | 'keyboard' | null>(null)
  const actions = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  function close() {
    clearTimeout(timer.current)
    setOpen(null)
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: these title bar actions are outside any form.
    <div
      className="guide-entry"
      role="group"
      aria-label={t('guide.title')}
      onMouseEnter={() => {
        clearTimeout(timer.current)
        if (!open) timer.current = setTimeout(() => setOpen('hover'), 250)
      }}
      onMouseLeave={() => {
        clearTimeout(timer.current)
        // The portal sits six pixels below the trigger. Give the pointer time to cross.
        if (open === 'hover') timer.current = setTimeout(close, 200)
      }}
    >
      {/* Keep the original 108 × 32 hit area around the 28px toolbar button. */}
      <Button
        ref={setAnchor}
        variant="ghost"
        size="custom"
        className="relative h-(--owl-toggle-size) min-w-[108px] gap-1.5 px-4 text-(length:--owl-text-2xs) font-normal text-foreground before:absolute before:inset-x-0 before:-inset-y-0.5"
        aria-haspopup="dialog"
        aria-expanded={!!open}
        aria-keyshortcuts="ArrowDown"
        onClick={show}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown') return
          e.preventDefault()
          clearTimeout(timer.current)
          setOpen('keyboard')
          actions.current?.querySelector('button')?.focus()
        }}
      >
        <GuideIcon />
        <span className="text-foreground/70">{t('guide.title')}</span>
      </Button>
      <AnchoredPopover
        open={!!open}
        anchor={anchor}
        placement="bottom-end"
        label={t('guide.title')}
        onClose={(reason) => {
          if (reason === 'escape' && actions.current?.contains(document.activeElement))
            anchor?.focus()
          close()
        }}
      >
        <div ref={actions} className="w-56 p-1">
          <p className="px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            {t('guide.hideHelp')}
          </p>
          <ActionButton
            onBlur={close}
            data-autofocus={open === 'keyboard' ? true : undefined}
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            onAction={() => update({ hidden: true })}
          >
            {t('guide.hide')}
          </ActionButton>
        </div>
      </AnchoredPopover>
    </div>
  )
}
