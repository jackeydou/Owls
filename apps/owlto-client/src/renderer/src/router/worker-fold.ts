import type { SessionItem } from '@owlto/sdk/shared/app'
import type { RouterWorker, WorkerReport } from '@owlto/sdk/shared/router'

/**
 * Splits a worker's items at its latest report: `before` folds behind the report and `after`
 * is what came since, such as a follow-up turn. The fold stays put while that turn runs, so
 * sending a message does not open it. With no report to fold behind, `report` is null and
 * everything is in `after`.
 */
export function splitAtReport(
  worker: RouterWorker,
  items: SessionItem[],
  /** True for an item that is the agent's final-message JSON report. */
  isReport: (item: SessionItem) => boolean
): {
  report: WorkerReport | null
  before: SessionItem[]
  reportItem: SessionItem | null
  after: SessionItem[]
} {
  const unfolded = { report: null, before: [], reportItem: null, after: items }
  if (!worker.report) return unfolded
  let end = worker.reportedThrough
    ? items.findIndex((item) => item.id === worker.reportedThrough) + 1
    : 0
  // Workers saved before the boundary was kept fold only while they rest on that report.
  if (end === 0) {
    if (!['reported', 'idle'].includes(worker.status)) return unfolded
    end = items.length
  }
  // A report the agent sent as its final message is shown once, as the report.
  let reportIndex = -1
  for (let i = end - 1; i >= 0 && reportIndex < 0; i--) if (isReport(items[i])) reportIndex = i
  return {
    report: worker.report,
    before: items.slice(0, end).filter((_, i) => i !== reportIndex),
    reportItem: reportIndex < 0 ? null : items[reportIndex],
    after: items.slice(end)
  }
}
