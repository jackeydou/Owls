# @owlto/workflows

Owlto's durable workflow engine. It runs scripts written against
[`@owlto/workflows-sdk`](../owlto-workflows-sdk) (Cloudflare Workflows syntax) in worker
threads and keeps instances, steps, events and logs in a SQLite database of its own. See
[docs/WORKFLOWS.md](../../docs/WORKFLOWS.md) for how a run works.

```ts
import { WorkflowEngine } from '@owlto/workflows'

const engine = new WorkflowEngine({ database, runnerEntry, buildDir })
engine.start()
await engine.saveWorkflow({ name: 'greet', language: 'ts', source })
const run = engine.create('greet', { params: { name: 'owl' } })
engine.sendEvent(run.id, { type: 'approved', payload: true })
```

- `database`: better-sqlite3 or anything with the same `exec` / `prepare().run|get|all`.
- `runnerEntry`: this package's `./runner` export, built by the host as its own file.
- Platform-free: no Electron imports. Source uses only erasable TypeScript, so
  `pnpm test` runs it with Node directly.
