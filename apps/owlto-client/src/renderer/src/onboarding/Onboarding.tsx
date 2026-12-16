import { effectiveTiers, providerSchema } from '@owlto/sdk/shared/agents'
import { guideSchema } from '@owlto/sdk/shared/app'
import { ActionButton } from '@renderer/components/ui/action-button'
import { BetaBadge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import {
  AppStoreIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronRightIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GlobeIcon,
  SmartphoneIcon,
  ToggleIcon,
  XIcon
} from '@renderer/components/ui/icons'
import { Select } from '@renderer/components/ui/select'
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDetectAgents } from '../app/agent-detection'
import { SettingRow } from '../app/SettingRow'
import { CodingAgents, ModelTiers, useReadyAgents } from '../app/SettingsAgents'
import { useAppStore } from '../app/store'
import { NewProjectDialog, type NewProjectSource } from '../router/AddProjectMenu'
import './onboarding.css'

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
          description={
            <>
              {t('guide.routerHelp')}
              {!available ? (
                <>
                  <br />
                  {t('guide.disconnected')}
                </>
              ) : null}
            </>
          }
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

/** Line drawings of each mode: a thread list beside one thread, or one list split by a wavy line. */
function ModeSketch({ single }: { single: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 160 96"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
    >
      {single ? (
        <>
          <path d="M44 16 H96 M44 26 H80" />
          <path d="M116 38 H136" className="guide-mode-mine" />
          <path
            d="M20 50 q5 -5 10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0"
            className="guide-mode-wave"
          />
          <path d="M44 64 H104 M44 74 H88" />
          <path d="M108 86 H136" className="guide-mode-mine" />
          <circle cx="32" cy="21" r="6" />
          <circle cx="32" cy="69" r="6" />
        </>
      ) : (
        <>
          <path d="M44 0 V96" className="guide-mode-frame" />
          <path d="M12 16 H32" className="guide-mode-mine" />
          <path d="M12 30 H30 M12 44 H28 M12 58 H32" />
          <path d="M64 22 H116 M64 32 H100" />
          <path d="M120 52 H144" className="guide-mode-mine" />
          <path d="M64 70 H124 M64 80 H108" />
          <circle cx="56" cy="27" r="5" />
          <circle cx="56" cy="75" r="5" />
        </>
      )}
    </svg>
  )
}

function ThreadMode() {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const save = useAppStore((s) => s.saveSettings)
  const single = settings.features.singleThread
  return (
    <div className="guide-modes" role="radiogroup" aria-label={t('guide.modes')}>
      {([false, true] as const).map((on) => (
        <label key={String(on)} className="guide-mode" data-selected={single === on}>
          <ModeSketch single={on} />
          <span className="guide-mode-name">
            <input
              type="radio"
              name="guide-mode"
              checked={single === on}
              onChange={() =>
                void save({ ...settings, features: { ...settings.features, singleThread: on } })
              }
            />
            {t(on ? 'guide.mode.single' : 'guide.mode.threads')}
            {on ? <BetaBadge /> : null}
          </span>
          <small className="guide-mode-help">
            {t(on ? 'guide.mode.singleHelp' : 'guide.mode.threadsHelp')}
          </small>
        </label>
      ))}
    </div>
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
      <header className="owlto-topbar justify-end">
        <ActionButton variant="ghost" size="sm" onAction={() => leaveGuide()}>
          {t('guide.close')}
          <XIcon size={14} />
        </ActionButton>
      </header>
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
          ) : step === 'mode' ? (
            <ThreadMode />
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
            {step === 'tiers' || step === 'mode' ? <small>{t('guide.saved')}</small> : null}
            <span className="grow" />
            {step !== 'more' ? (
              <ActionButton size="sm" variant="ghost" onAction={() => leaveGuide()}>
                {t('guide.later')}
              </ActionButton>
            ) : null}
            {step === 'more' ? (
              <ActionButton onAction={() => leaveGuide(true)}>{t('guide.finish')}</ActionButton>
            ) : (
              <ActionButton
                onAction={async () => {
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
        </section>
      </div>
    </main>
  )
}
