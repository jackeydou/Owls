# @owlto/workflows-sdk

What an Owlto workflow script imports, as `owlto:workflows` (or `cloudflare:workers`).
It follows Cloudflare Workflows:

```ts
import { NonRetryableError, WorkflowEntrypoint, z, type WorkflowEvent, type WorkflowStep } from 'owlto:workflows'

const Params = z.object({ url: z.string().url().describe('Page to read') })
type Params = z.infer<typeof Params>

export class Digest extends WorkflowEntrypoint<{}, Params> {
  static params = Params

  async run(event: WorkflowEvent<Params>, step: WorkflowStep) {
    const page = await step.do('fetch', { retries: { limit: 3, delay: '5 seconds', backoff: 'exponential' } }, async () => {
      const res = await fetch(event.payload.url)
      if (res.status === 404) throw new NonRetryableError('gone')
      return await res.text()
    })
    await step.sleep('cool down', '1 hour')
    const ok = await step.waitForEvent<{ approved: boolean }>('review', {
      type: 'review',
      timeout: '3 days',
      schema: z.object({ approved: z.boolean().describe('Approve') })
    })
    return { length: page.length, approved: ok.payload.approved }
  }
}
```

Inputs are zod schemas (Owlto-only): `static params` for a run's params and `schema` on
`waitForEvent` for an event's payload. Owlto checks what comes in against them, fills in
defaults, and builds the form a person fills in from them.

Owlto also lets a step ask the user's coding agents (not part of Cloudflare's API):

```ts
import { claude } from 'owlto:workflows'

const { label } = await step.do('classify', () =>
  claude<{ label: string }>({
    prompt: `Label this issue: ${text}`,
    outputSchema: { type: 'object', properties: { label: { type: 'string' } }, required: ['label'] }
  })
)
```

`codex()`, `grok()` (`cursor()`), `antigravity()` (`agy()`) and `agent(name, options)` work
the same. Without `outputSchema` the call returns the agent's text. Call them inside
`step.do`.

Rules: code outside `step.do` must be deterministic, since `run` replays from the top after
every suspension; step results are JSON (at most 1 MiB); a script is one file and may import
Node built-ins. The runner provides the classes at run time; this package is the typed
reference and what the runner itself uses.
