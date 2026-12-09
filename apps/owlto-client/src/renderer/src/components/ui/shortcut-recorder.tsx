import { cn } from '@renderer/lib/utils'
import { type KeyboardEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from './button'
import { IconButton } from './icon-button'
import { XIcon } from './icons'

/** Keys by `KeyboardEvent.code`, spelled as Electron accelerators spell them. */
const NAMED_KEYS: Readonly<Record<string, string>> = {
  Space: 'Space',
  Tab: 'Tab',
  Enter: 'Return',
  Backspace: 'Backspace',
  Delete: 'Delete',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Minus: '-',
  Equal: '=',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\'
}
const SYMBOLS: Readonly<Record<string, string>> = {
  Command: '⌘',
  Control: '⌃',
  Alt: '⌥',
  Shift: '⇧',
  Return: '↩',
  Backspace: '⌫',
  Delete: '⌦',
  Tab: '⇥',
  Up: '↑',
  Down: '↓',
  Left: '←',
  Right: '→'
}
const FUNCTION_KEY = /^F(?:[1-9]|1\d|2[0-4])$/

/** The key a keydown names, by its physical position so layouts and Option don't change it. */
function keyOf(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit\d$/.test(code)) return code.slice(5)
  if (FUNCTION_KEY.test(code)) return code
  return NAMED_KEYS[code] ?? null
}

/**
 * The accelerator a keydown makes, such as `Command+Shift+G`: modifiers in a fixed order,
 * then the key. Null while only modifiers are down, or for a key Electron cannot bind.
 */
export function acceleratorOf(event: {
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}): string | null {
  const key = keyOf(event.code)
  if (!key) return null
  const modifiers = [
    event.metaKey && 'Command',
    event.ctrlKey && 'Control',
    event.altKey && 'Alt',
    event.shiftKey && 'Shift'
  ].filter((part): part is string => Boolean(part))
  return [...modifiers, key].join('+')
}

/** An accelerator the way macOS menus show it, such as ⌘⇧G. */
export function shortcutLabel(accelerator: string): string {
  return accelerator
    .split('+')
    .map((part) => SYMBOLS[part] ?? part)
    .join('')
}

/**
 * Records a global shortcut. Click it, then press the keys: at least one modifier and a key,
 * or a function key alone. Escape cancels; the clear button removes the shortcut.
 */
export function ShortcutRecorder({
  value,
  onChange,
  id,
  className,
  'aria-labelledby': labelledBy
}: {
  value: string | null
  onChange: (accelerator: string | null) => void
  id?: string
  className?: string
  'aria-labelledby'?: string
}) {
  const { t } = useTranslation()
  const [recording, setRecording] = useState(false)
  const [hint, setHint] = useState(false)
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!recording) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') {
      setRecording(false)
      setHint(false)
      return
    }
    const accelerator = acceleratorOf(event)
    if (!accelerator) return
    if (!accelerator.includes('+') && !FUNCTION_KEY.test(accelerator)) {
      setHint(true)
      return
    }
    setRecording(false)
    setHint(false)
    onChange(accelerator)
  }
  return (
    <div className={cn('owlto-shortcut-recorder', className)}>
      <Button
        id={id}
        type="button"
        variant="outline"
        size="sm"
        aria-labelledby={labelledBy}
        aria-pressed={recording}
        aria-describedby={hint && id ? `${id}-hint` : undefined}
        onClick={() => {
          setRecording((on) => !on)
          setHint(false)
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setRecording(false)
          setHint(false)
        }}
      >
        {recording ? t('shortcut.recording') : value ? shortcutLabel(value) : t('shortcut.record')}
      </Button>
      {value && !recording ? (
        <IconButton
          icon={<XIcon size={14} />}
          label={t('shortcut.clear')}
          size="sm"
          onClick={() => onChange(null)}
        />
      ) : null}
      {hint ? (
        <span id={id ? `${id}-hint` : undefined} className="owlto-shortcut-hint" role="status">
          {t('shortcut.needsModifier')}
        </span>
      ) : null}
    </div>
  )
}
