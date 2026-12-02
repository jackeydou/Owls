import { create } from 'zustand'
import type { Failure, Reply } from '../../../shared/app'
import type {
  AscAccount,
  AscAddAccount,
  AscCreateVersion,
  AscDeleteScreenshot,
  AscDistribute,
  AscDistributed,
  AscInvite,
  AscOverview,
  AscReply,
  AscSaveVersion,
  AscUploadScreenshot,
  AscVersionActionInput,
  AscVersionRef
} from '../../../shared/app-store'
import { UIError } from '../app/failures'

/** One project's App Store data as the panel last loaded it. */
export type OverviewState =
  | { status: 'loading'; data: AscOverview | null }
  | { status: 'ready'; data: AscOverview }
  | { status: 'failed'; data: AscOverview | null; failure: Failure }

type AppStoreState = {
  /** Null until loaded. */
  accounts: AscAccount[] | null
  overviews: Record<string, OverviewState>
  /** The project the panel shows, when the user picked one. */
  pickedProjectId: string | null
}

export const useAppStoreStore = create<AppStoreState>(() => ({
  accounts: null,
  overviews: {},
  pickedProjectId: null
}))

const api = () => window.owlto.appStore

/** Unwraps a reply; a failure throws, so action buttons show it and callers can catch it. */
async function call<T>(run: () => Promise<Reply<T>>): Promise<T> {
  const reply = await run()
  if (!reply.ok) throw new UIError(reply.error)
  return reply.value
}

const failureOf = (error: unknown): Failure =>
  error instanceof UIError
    ? error.failure
    : { code: 'native_error', message: error instanceof Error ? error.message : '' }

export const appStoreActions = {
  async loadAccounts(): Promise<void> {
    try {
      useAppStoreStore.setState({ accounts: await call(() => api().accounts()) })
    } catch {
      useAppStoreStore.setState((state) => ({ accounts: state.accounts ?? [] }))
    }
  },
  async addAccount(input: AscAddAccount): Promise<void> {
    useAppStoreStore.setState({ accounts: await call(() => api().addAccount(input)) })
  },
  async removeAccount(accountId: string): Promise<void> {
    useAppStoreStore.setState({ accounts: await call(() => api().removeAccount(accountId)) })
  },
  apps: (accountId: string) => call(() => api().apps(accountId)),
  pickProject(projectId: string): void {
    useAppStoreStore.setState({ pickedProjectId: projectId })
  },
  /** Reads the project's app again; earlier data stays on screen while it loads. */
  async refresh(projectId: string): Promise<void> {
    const before = useAppStoreStore.getState().overviews[projectId]
    const set = (next: OverviewState) =>
      useAppStoreStore.setState((state) => ({
        overviews: { ...state.overviews, [projectId]: next }
      }))
    set({ status: 'loading', data: before?.data ?? null })
    try {
      set({ status: 'ready', data: await call(() => api().overview(projectId)) })
    } catch (error) {
      set({ status: 'failed', data: before?.data ?? null, failure: failureOf(error) })
    }
  },
  async distribute(input: AscDistribute): Promise<AscDistributed> {
    const result = await call(() => api().distribute(input))
    void appStoreActions.refresh(input.projectId)
    return result
  },
  async invite(input: AscInvite): Promise<void> {
    await call(() => api().invite(input))
    void appStoreActions.refresh(input.projectId)
  },
  async reply(input: AscReply): Promise<void> {
    await call(() => api().reply(input))
    void appStoreActions.refresh(input.projectId)
  },
  async createVersion(input: AscCreateVersion) {
    const version = await call(() => api().createVersion(input))
    void appStoreActions.refresh(input.projectId)
    return version
  },
  version: (input: AscVersionRef) => call(() => api().version(input)),
  async saveVersion(input: AscSaveVersion) {
    const detail = await call(() => api().saveVersion(input))
    void appStoreActions.refresh(input.projectId)
    return detail
  },
  async versionAction(input: AscVersionActionInput): Promise<void> {
    await call(() => api().versionAction(input))
    void appStoreActions.refresh(input.projectId)
  },
  screenshots: (projectId: string, localizationId: string) =>
    call(() => api().screenshots(projectId, localizationId)),
  uploadScreenshot: (input: AscUploadScreenshot) => call(() => api().uploadScreenshot(input)),
  deleteScreenshot: (input: AscDeleteScreenshot) => call(() => api().deleteScreenshot(input))
}

export { failureOf as appStoreFailure }
