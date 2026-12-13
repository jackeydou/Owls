import type { AppSettings } from '../../../shared/app'
import type { useAppStore } from '../app/store'

/** Closing a review of an already completed guide never turns it into a skip. */
export function showGuideEntry(
  { onboarding, guide }: Pick<AppSettings, 'onboarding' | 'guide'>,
  view: ReturnType<typeof useAppStore.getState>['view']
) {
  return onboarding === 'skipped' && !guide.hidden && view !== 'guide' && view !== 'settings'
}
