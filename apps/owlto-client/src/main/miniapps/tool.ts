import { z } from 'zod'
import { miniappIdSchema } from '../../shared/miniapps.js'
import type { ReportToolResult } from '../router/report.js'
import { asyncWorkerTool, type WorkerTool, workerTool } from '../router/worker-tools.js'
import type { MiniappService } from './service.js'

/** The part of the mini app service the worker tools use. */
export type WorkerMiniapps = Pick<MiniappService, 'list' | 'create' | 'build' | 'reportProblem'>

/** Long build logs are cut here; esbuild's first errors are the ones that matter. */
const BUILD_LOG_LIMIT = 8_000

const appId = miniappIdSchema.describe(
  'The app id: its folder name in the Apps folder, lowercase words joined by hyphens, such as "english-grammar".'
)

/**
 * The `app_*` tools a worker in the Apps project gets: make a mini app from the scaffold,
 * build it, and list the apps there. Sorted by name, like every worker tool list.
 */
export function miniappTools(miniapps: WorkerMiniapps): WorkerTool[] {
  return [
    asyncWorkerTool(
      'app_build',
      'Build a mini app with Owlto’s bundler, the same way Owlto builds it before opening it. Returns ok and the build log; fix every error it reports and build again until ok is true, before you report the app.',
      z.object({ appId }),
      async (input): Promise<ReportToolResult> => {
        const build = await miniapps.build(input.appId)
        return {
          ok: true,
          text: JSON.stringify({
            ok: build.ok,
            durationMs: build.durationMs,
            log: build.log.slice(0, BUILD_LOG_LIMIT)
          })
        }
      }
    ),
    workerTool(
      'app_create',
      'Create a new mini app folder from Owlto’s scaffold: owlto.app.json with its name, and a React entry (src/main.tsx, src/App.tsx, src/App.module.css) that builds as it is. Returns the folder and its files. Fails if the id is taken; change an existing app in place instead.',
      z.object({
        appId,
        name: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .describe('The name people see, in the user’s language, such as "English Grammar".')
      }),
      (input) => miniapps.create(input.appId, input.name)
    ),
    workerTool(
      'app_list',
      'List the mini apps in the Apps folder: id, name, and when each was last built (null if never).',
      z.object({}),
      () => miniapps.list()
    )
  ]
}
