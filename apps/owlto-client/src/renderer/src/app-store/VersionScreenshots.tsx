import type { Failure } from '@owlto/sdk/shared/app'
import {
  ASC_SCREENSHOT_LIMIT,
  ASC_SCREENSHOT_MAX_BYTES,
  ASC_SCREENSHOT_TYPES,
  type AscPlatform,
  type AscScreenshot,
  type AscScreenshotSet
} from '@owlto/sdk/shared/app-store'
import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import { LoaderIcon, UploadIcon, XIcon } from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorLine } from './parts'
import { appStoreActions, appStoreFailure } from './store'

const SCREENSHOT_FILE = /\.(png|jpe?g)$/i

/** A display type as a person reads it, such as "iPhone 6.7″"; unknown types show as sent. */
function useDisplayTypeLabel() {
  const { t, i18n } = useTranslation()
  return (type: string) => {
    const key = `appStore.display.${type}`
    return i18n.exists(key) ? t(key) : type
  }
}

/** The screenshots of one language of a version, by display size, with upload and delete. */
export function VersionScreenshots({
  projectId,
  localizationId,
  platform,
  editable
}: {
  projectId: string
  localizationId: string
  platform: AscPlatform
  editable: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  const label = useDisplayTypeLabel()
  const fileInput = useRef<HTMLInputElement>(null)
  const [sets, setSets] = useState<AscScreenshotSet[] | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [type, setType] = useState<string | null>(null)
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [removing, setRemoving] = useState<AscScreenshot | null>(null)
  const [tooLarge, setTooLarge] = useState<string[]>([])

  useEffect(() => {
    let live = true
    setSets(null)
    setFailure(null)
    appStoreActions.screenshots(projectId, localizationId).then(
      (value) => {
        if (live) setSets(value)
      },
      (error) => {
        if (live) setFailure(appStoreFailure(error))
      }
    )
    return () => {
      live = false
    }
  }, [projectId, localizationId])

  const types = [
    ...new Set([...(sets ?? []).map((set) => set.displayType), ...ASC_SCREENSHOT_TYPES[platform]])
  ]
  const current = type && types.includes(type) ? type : (types[0] ?? null)
  const shots = sets?.find((set) => set.displayType === current)?.screenshots ?? []
  const room = ASC_SCREENSHOT_LIMIT - shots.length

  async function upload(files: File[]) {
    if (!current) return
    const images = files.filter((file) => SCREENSHOT_FILE.test(file.name))
    setTooLarge(
      images.filter((file) => file.size > ASC_SCREENSHOT_MAX_BYTES).map((file) => file.name)
    )
    const picked = images.filter((file) => file.size <= ASC_SCREENSHOT_MAX_BYTES).slice(0, room)
    if (!picked.length) return
    setFailure(null)
    setUploading({ done: 0, total: picked.length })
    try {
      for (const [index, file] of picked.entries()) {
        const data = new Uint8Array(await file.arrayBuffer())
        setSets(
          await appStoreActions.uploadScreenshot({
            projectId,
            localizationId,
            displayType: current,
            fileName: file.name,
            data
          })
        )
        setUploading({ done: index + 1, total: picked.length })
      }
    } catch (error) {
      setFailure(appStoreFailure(error))
    } finally {
      setUploading(null)
    }
  }

  async function remove(screenshot: AscScreenshot) {
    setFailure(null)
    try {
      await appStoreActions.deleteScreenshot({ projectId, screenshotId: screenshot.id })
    } catch (error) {
      setFailure(appStoreFailure(error))
      throw error
    }
    setRemoving(null)
    setSets((list) =>
      (list ?? []).map((set) => ({
        ...set,
        screenshots: set.screenshots.filter((item) => item.id !== screenshot.id)
      }))
    )
  }

  return (
    <section className="asc-shots" aria-labelledby={`${id}-title`}>
      <header>
        <h4 id={`${id}-title`}>{t('appStore.screenshots')}</h4>
        {types.length > 1 ? (
          <Select
            aria-label={t('appStore.displayType')}
            value={current ?? ''}
            onChange={(event) => setType(event.target.value)}
          >
            {types.map((value) => {
              const count = sets?.find((set) => set.displayType === value)?.screenshots.length ?? 0
              return (
                <option key={value} value={value}>
                  {label(value)}
                  {count ? ` (${count})` : ''}
                </option>
              )
            })}
          </Select>
        ) : null}
      </header>
      {sets === null && !failure ? (
        <p className="asc-empty">
          <LoaderIcon size={14} className="animate-spin" />
          {t('appStore.loadingScreenshots')}
        </p>
      ) : null}
      {sets ? (
        <ul className="asc-shot-grid">
          {shots.map((shot) => (
            <li key={shot.id} className="asc-shot" data-state={shot.state}>
              {shot.thumbnailUrl ? (
                <img src={shot.thumbnailUrl} alt={shot.fileName} loading="lazy" />
              ) : (
                <span className="asc-shot-placeholder">
                  {t(`appStore.screenshotState.${shot.state}`)}
                </span>
              )}
              {editable ? (
                <IconButton
                  size="custom"
                  variant="unstyled"
                  className="asc-shot-remove"
                  icon={<XIcon size={12} />}
                  label={t('appStore.removeScreenshot', { name: shot.fileName })}
                  tooltip={t('appStore.removeScreenshotShort')}
                  onClick={() => setRemoving(shot)}
                />
              ) : null}
            </li>
          ))}
          {editable && room > 0 ? (
            <li className="asc-shot asc-shot-add" data-dragging={dragging || undefined}>
              {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop target only; the Add button is the keyboard and pointer path. */}
              <div
                className="asc-shot-drop"
                onDragOver={(event) => {
                  event.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault()
                  setDragging(false)
                  if (!uploading) void upload([...event.dataTransfer.files])
                }}
              >
                <Button
                  size="sm"
                  variant="ghost"
                  pending={uploading !== null}
                  disabled={uploading !== null}
                  onClick={() => fileInput.current?.click()}
                >
                  {uploading ? null : <UploadIcon size={14} />}
                  {uploading
                    ? t('appStore.uploadingScreenshots', uploading)
                    : t('appStore.addScreenshots')}
                </Button>
                <small>{t('appStore.screenshotRoom', { count: room })}</small>
              </div>
              <input
                ref={fileInput}
                type="file"
                accept=".png,.jpg,.jpeg"
                multiple
                hidden
                aria-label={t('appStore.addScreenshots')}
                onChange={(event) => {
                  const files = [...(event.target.files ?? [])]
                  event.target.value = ''
                  void upload(files)
                }}
              />
            </li>
          ) : null}
        </ul>
      ) : null}
      {sets && !shots.length && !editable ? (
        <p className="asc-empty">{t('appStore.noScreenshots')}</p>
      ) : null}
      {tooLarge.length ? (
        <p className="asc-error" role="alert">
          {t('appStore.screenshotTooLarge', { names: tooLarge.join(', ') })}
        </p>
      ) : null}
      {failure ? <ErrorLine failure={failure} /> : null}
      {removing ? (
        <Dialog
          className="asc-dialog"
          aria-labelledby={`${id}-remove`}
          onClose={() => setRemoving(null)}
        >
          <h2 id={`${id}-remove`}>{t('appStore.removeScreenshotTitle')}</h2>
          <p>{t('appStore.removeScreenshotBody', { name: removing.fileName })}</p>
          <footer>
            <Button size="sm" variant="outline" onClick={() => setRemoving(null)}>
              {t('appStore.cancel')}
            </Button>
            <ActionButton size="sm" variant="destructive" onAction={() => remove(removing)}>
              {t('appStore.remove')}
            </ActionButton>
          </footer>
        </Dialog>
      ) : null}
    </section>
  )
}
