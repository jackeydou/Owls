import type { AppSettings } from '../../shared/app.js'

/** A new database gets one invitation, consumed even if the window reloads. */
export function startupGuide(firstRun: boolean) {
  let pending = firstRun
  return ({ guide, onboarding }: Pick<AppSettings, 'guide' | 'onboarding'>) => {
    const show = pending && !guide.hidden && onboarding === 'pending'
    pending = false
    return show
  }
}
