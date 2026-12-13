import { ActionButton } from '@renderer/components/ui/action-button'
import { Button } from '@renderer/components/ui/button'
import { Dialog } from '@renderer/components/ui/dialog'
import { IconButton } from '@renderer/components/ui/icon-button'
import {
  AppStoreIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronRightIcon,
  EllipsisIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GlobeIcon,
  ListIcon,
  SmartphoneIcon,
  ToggleIcon,
  XIcon
} from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { effectiveTiers, providerSchema } from '../../../shared/agents'
import { guideSchema } from '../../../shared/app'
import { useDetectAgents } from '../app/agent-detection'
import { SettingRow } from '../app/SettingRow'
import { CodingAgents, ModelTiers, useReadyAgents } from '../app/SettingsAgents'
import { useAppStore } from '../app/store'
import { NewProjectDialog, type NewProjectSource } from '../router/AddProjectMenu'
import './onboarding.css'

export function GuideEntry() {
  const { t } = useTranslation()
  const guide = useAppStore((s) => s.settings.guide)
  const view = useAppStore((s) => s.view)
  const showGuide = useAppStore((s) => s.showGuide)
  const leaveGuide = useAppStore((s) => s.leaveGuide)
  const updateGuide = useAppStore((s) => s.updateGuide)
  const [confirm, setConfirm] = useState(false)
  const active = view === 'guide'
  return (
    <div className="guide-entry" data-active={active}>
      {!guide.hidden ? (
        <>
          {active ? (
            <span className="inline-flex items-center gap-2 rounded-(--owl-radius-sm) bg-card-muted px-3 h-8 text-(length:--owl-text-xs) font-semibold">
              <ListIcon size={15} />
              {t('guide.title')}
            </span>
          ) : (
            <Button size="sm" variant="ghost" onClick={showGuide}>
              <ListIcon size={15} />
              {t('guide.title')}
            </Button>
          )}
          <IconButton
            size="sm"
            label={t('guide.hide')}
            icon={<EllipsisIcon size={16} />}
            onClick={() => setConfirm(true)}
          />
        </>
      ) : null}
      {active ? (
        <Button variant="ghost" size="sm" onClick={() => leaveGuide()}>
          {t('guide.close')}
          <XIcon size={14} />
        </Button>
      ) : null}
      {confirm ? (
        <Dialog aria-label={t('guide.hide')} onClose={() => setConfirm(false)}>
          <h2 className="font-semibold">{t('guide.hide')}</h2>
          <p className="my-4 text-muted-foreground">{t('guide.hideHelp')}</p>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
              {t('cancel')}
            </Button>
            <ActionButton
              size="sm"
              onAction={async () => {
                await updateGuide({ hidden: true })
                setConfirm(false)
              }}
            >
              {t('guide.confirm')}
            </ActionButton>
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}

function Connections() {
  const { t } = useTranslation()
  useDetectAgents()
  const ready = useReadyAgents()
  const settings = useAppStore((s) => s.settings)
  const save = useAppStore((s) => s.saveSettings)
  const { engine } = settings.router
  const available = engine === 'owlto' ? Boolean(settings.router.owlto) : ready.includes(engine)
  return (
    <>
      <CodingAgents guide />
      {ready.length ? (
        <SettingRow
          label={t('guide.router')}
          htmlFor="guide-router"
          description={available ? t('guide.routerHelp') : t('guide.disconnected')}
        >
          <Select
            id="guide-router"
            value={engine}
            onChange={(event) => {
              const next = providerSchema.safeParse(event.target.value)
              if (next.success)
                void save({
                  ...settings,
                  router: { ...settings.router, engine: next.data, model: null }
                })
            }}
          >
            {engine === 'owlto' || !available ? (
              <option disabled value={engine}>
                {t(`router.engineLabel.${engine}`)}
              </option>
            ) : null}
            {ready.map((p) => (
              <option key={p} value={p}>
                {t(`agent.${p}`)}
              </option>
            ))}
          </Select>
        </SettingRow>
      ) : (
        <p className="mt-4 text-muted-foreground">{t('guide.account')}</p>
      )}
    </>
  )
}

function Projects() {
  const { t } = useTranslation()
  const [source, setSource] = useState<NewProjectSource | null>(null)
  const projects = useAppStore((s) => s.projects)
  const pick = useAppStore((s) => s.pickProject)
  return (
    <>
      <SettingRow label={t('workspace.name')} description={t('workspaceFolderBody')} />
      {projects.map((p) => (
        <SettingRow key={p.id} label={p.name} description={p.path}>
          <CheckIcon size={16} />
        </SettingRow>
      ))}
      <h3 className="owlto-settings-heading">{t('addProject')}</h3>
      <ActionButton
        variant="ghost"
        className="guide-link"
        icon={<FolderOpenIcon size={18} />}
        onAction={pick}
      >
        {t('project.add.open')}
        <ChevronRightIcon size={16} />
      </ActionButton>
      <Button variant="ghost" className="guide-link" onClick={() => setSource('github')}>
        <GlobeIcon size={18} />
        {t('project.add.github')}
        <ChevronRightIcon size={16} />
      </Button>
      <Button variant="ghost" className="guide-link" onClick={() => setSource('quick')}>
        <FolderPlusIcon size={18} />
        {t('project.add.quick')}
        <ChevronRightIcon size={16} />
      </Button>
      {source ? <NewProjectDialog source={source} onClose={() => setSource(null)} /> : null}
    </>
  )
}

function Explore() {
  const { t } = useTranslation()
  const show = useAppStore((s) => s.showSettings)
  const tools = useAppStore((s) => s.showDevToolsSettings)
  return (
    <>
      <Button variant="ghost" className="guide-link" onClick={() => show('features')}>
        <ToggleIcon size={18} />
        {t('features.title')}
        <span className="text-muted-foreground font-normal">{t('guide.features')}</span>
        <ChevronRightIcon size={16} />
      </Button>
      <h3 className="owlto-settings-heading">{t('devTools.title')}</h3>
      {(
        [
          ['browser', 'browserSettings.title', GlobeIcon],
          ['simulator', 'simulatorSettings.title', SmartphoneIcon],
          ['appStore', 'appStore.title', AppStoreIcon]
        ] as const
      ).map(([tab, title, Icon]) => (
        <Button key={tab} variant="ghost" className="guide-link" onClick={() => tools(tab)}>
          <Icon size={18} />
          {t(title)}
          <ChevronRightIcon size={16} />
        </Button>
      ))}
    </>
  )
}

const steps = guideSchema.shape.step.options
export function Onboarding() {
  const { t } = useTranslation()
  const { settings, projects, leaveGuide, updateGuide } = useAppStore()
  const ready = useReadyAgents()
  const { step, reviewed } = settings.guide
  const index = steps.indexOf(step)
  const live = effectiveTiers(settings.agentTiers).some((row) => ready.includes(row.provider))
  const engine = settings.router.engine
  const [askRouter, setAskRouter] = useState(false)
  const checks = {
    agents:
      ready.length > 0 &&
      (engine === 'owlto' ? Boolean(settings.router.owlto) : ready.includes(engine)),
    projects: projects.some((p) => !p.fixed),
    tiers: reviewed && live,
    more: settings.onboarding === 'done'
  }
  return (
    <main className="owlto-settings-page guide">
      <header className="owlto-topbar" />
      <div className="owlto-settings-scroll" key={step}>
        <section className="owlto-settings-content owlto-settings-section owlto-agents-page">
          <nav aria-label={t('guide.title')}>
            {steps.map((key, i) => (
              <Fragment key={key}>
                {i > 0 ? <span aria-hidden="true" /> : null}
                <Button
                  variant="ghost"
                  size="custom"
                  aria-current={key === step ? 'step' : undefined}
                  data-done={checks[key]}
                  disabled={key === step}
                  onClick={() => void updateGuide({ step: key })}
                >
                  <b>{checks[key] && key !== step ? <CheckIcon size={13} /> : i + 1}</b>
                  {t(`guide.${key}`)}
                </Button>
              </Fragment>
            ))}
          </nav>
          <h2>{t(`guide.${step}Title`)}</h2>
          <p>{t(`guide.${step}Body`)}</p>
          {step === 'agents' ? (
            <Connections />
          ) : step === 'projects' ? (
            <Projects />
          ) : step === 'tiers' ? (
            <>
              <ModelTiers />
              {!ready.length ? (
                <SettingRow label={t('guide.needAgent')}>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void updateGuide({ step: 'agents' })}
                  >
                    {t('guide.agents')}
                  </Button>
                </SettingRow>
              ) : !live ? (
                <p>{t('guide.noLive')}</p>
              ) : null}
            </>
          ) : (
            <Explore />
          )}
          <footer>
            {index > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void updateGuide({ step: steps[index - 1] })}
              >
                <ArrowLeftIcon size={14} />
                {t('guide.back')}
              </Button>
            ) : null}
            {step === 'tiers' ? <small>{t('guide.saved')}</small> : null}
            <span className="grow" />
            {step !== 'more' ? (
              <Button size="sm" variant="ghost" onClick={() => leaveGuide()}>
                {t('guide.later')}
              </Button>
            ) : null}
            {step === 'more' ? (
              <Button onClick={() => leaveGuide(true)}>{t('guide.finish')}</Button>
            ) : (
              <ActionButton
                onAction={async () => {
                  if (step === 'agents' && ready.length && !checks.agents) {
                    setAskRouter(true)
                    return
                  }
                  await updateGuide({
                    step: steps[index + 1],
                    reviewed: step === 'tiers' ? live : reviewed
                  })
                }}
              >
                {step === 'tiers'
                  ? t(live ? 'guide.order' : 'guide.continue')
                  : step === 'projects'
                    ? t('guide.configure')
                    : t('guide.next')}
                {step === 'agents' && ready.length
                  ? ` · ${t('guide.count', { count: ready.length })}`
                  : null}
                <ArrowRightIcon size={15} />
              </ActionButton>
            )}
          </footer>
          {askRouter && step === 'agents' && ready[0] ? (
            <Dialog aria-label={t('guide.router')} onClose={() => setAskRouter(false)}>
              <h2>{t('guide.router')}</h2>
              <p>{t('guide.disconnected')}</p>
              <div className="mt-5 flex justify-end gap-2">
                <ActionButton
                  size="sm"
                  variant="ghost"
                  onAction={() => {
                    setAskRouter(false)
                    return updateGuide({ step: 'projects' })
                  }}
                >
                  {t('guide.defer')}
                </ActionButton>
                <ActionButton
                  size="sm"
                  onAction={async () => {
                    setAskRouter(false)
                    const { settings, saveSettings } = useAppStore.getState()
                    if (
                      await saveSettings({
                        ...settings,
                        router: { ...settings.router, engine: ready[0], model: null }
                      })
                    )
                      await updateGuide({ step: 'projects' })
                  }}
                >
                  {t('guide.use', { agent: t(`agent.${ready[0]}`) })}
                </ActionButton>
              </div>
            </Dialog>
          ) : null}
        </section>
      </div>
    </main>
  )
}
