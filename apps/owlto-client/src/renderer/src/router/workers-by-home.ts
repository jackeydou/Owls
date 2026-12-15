import type { Router } from '@owlto/sdk/shared/app'
import type { RouterWorker } from '@owlto/sdk/shared/router'

const newestFirst = (a: RouterWorker, b: RouterWorker): number =>
  b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)

/**
 * Lists a device's workers under their homes, newest first, leaving out removed workers,
 * workers of archived threads, and workers already listed under an earlier device.
 */
export function workersByHome(
  routers: Router[],
  workers: RouterWorker[],
  homes: ReadonlyMap<string, string>,
  seen: Set<string>
): Map<string, RouterWorker[]> {
  const archived = new Set(routers.filter((r) => r.archivedAt).map((r) => r.id))
  const result = new Map<string, RouterWorker[]>()
  for (const worker of [...workers].sort(newestFirst)) {
    if (worker.status === 'removed' || archived.has(worker.routerId) || seen.has(worker.id))
      continue
    seen.add(worker.id)
    const home = homes.get(worker.id)
    if (home === undefined) continue
    const list = result.get(home)
    if (list) list.push(worker)
    else result.set(home, [worker])
  }
  return result
}
