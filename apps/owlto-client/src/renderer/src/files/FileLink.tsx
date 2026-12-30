import { type FileBase, looksLikeFilePath } from '@owlto/sdk/shared/file-preview'
import { type ComponentProps, createContext, type ReactNode, useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { useScopeDevice } from '../remote/device-scope'
import { useFileRefOpens } from './ref-check'
import { useFilesStore } from './store'

/**
 * Where a relative path in the Markdown being rendered is looked up. Without a provider
 * a relative path is only found when it is absolute or under `~`.
 */
export const FileBaseContext = createContext<FileBase>({ kind: 'none' })

/** A local file named in agent output; a click shows it in the right sidebar's viewer. */
export function FileLink({
  path,
  className,
  children
}: {
  path: string
  className?: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  const base = useContext(FileBaseContext)
  const openFile = useFilesStore((s) => s.openFile)
  const device = useScopeDevice()
  return (
    <button
      type="button"
      className={className ?? 'owlto-file-link'}
      aria-label={t('files.openLabel', { path })}
      onClick={() => openFile({ ref: path, base }, device)}
    >
      {children}
    </button>
  )
}

/**
 * Inline code that reads as a file path, such as `src/main/app/ipc.ts:134`, becomes a FileLink
 * once the viewer is known to open it; names that open nothing, such as a file in a container
 * or an API route, stay plain code.
 */
export function InlineFileCode({ children, className, node: _node, ...rest }: InlineCodeProps) {
  const text = typeof children === 'string' ? children : null
  const candidate = text !== null && looksLikeFilePath(text) ? text : null
  const base = useContext(FileBaseContext)
  const opens = useFileRefOpens(candidate, base)
  if (candidate === null || !opens)
    return (
      <code className={className} {...rest}>
        {children}
      </code>
    )
  return (
    <FileLink path={candidate} className="owlto-file-code">
      <code className={className}>{candidate}</code>
    </FileLink>
  )
}
type InlineCodeProps = ComponentProps<'code'> & { node?: unknown }
