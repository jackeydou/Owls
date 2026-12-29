import type { BuiltinSkill } from '../toolkit/service.js'

/** The folder name of the bundled workflow skill; user skills cannot take it. */
export const WORKFLOWS_SKILL_NAME = 'owlto-workflows'

const SKILL_MD = `---
name: owlto-workflows
description: Write, save and run Owlto workflows, durable JS/TS scripts in Cloudflare Workflows syntax that any agent can run again later, and that can ask Claude, Codex, Grok Build or Antigravity to process data mid-script. Use when the user wants a repeatable or long-running multi-step job (a weekly report, a check that waits hours, a flow that waits for an approval), says "make this reusable", or asks to run, change, or follow a saved workflow. Only inside Owlto, when the save_workflow / run_workflow tools are available.
---

# Owlto workflows

An Owlto workflow is one JS or TS file saved in Owlto under a name. Owlto runs it in the
background, keeps each finished step in its own database, and carries the run across
sleeps, waits, retries and app restarts. Any agent in Owlto can run a saved workflow
again with new params, so write one when a job will be repeated or must outlive one turn.

If you do not have the \`save_workflow\` or \`run_workflow\` tools, you are not running
inside Owlto with Owlto Workflow turned on: ignore this skill.

## Tools

| Tool | Use it to |
| --- | --- |
| \`list_workflows\` | See what is saved. Check first: the job may already have a workflow. |
| \`read_workflow\` | Read a script, to learn its params or change it. |
| \`save_workflow\` | Save a script, from a file you wrote (\`file\`) or inline (\`source\`). Saving the same name again makes a new version. |
| \`run_workflow\` | Start a run with \`params\` (the script's \`event.payload\`, matching its \`paramsSchema\`). |
| \`workflow_runs\` | List runs, or one run's steps, logs, output and error. |
| \`control_workflow_run\` | \`send_event\`, \`pause\`, \`resume\`, \`terminate\` or \`restart\` a run. |
| \`delete_workflow\` | Delete a workflow and all its runs. Only when the user asks. |

You get a message with the output or error when a run you started ends. Do not poll for
it, and do not wait in your turn for a run that sleeps or waits: finish your turn.

## The script

\`\`\`ts
import { NonRetryableError, WorkflowEntrypoint, z, type WorkflowEvent, type WorkflowStep } from 'owlto:workflows'

const Params = z.object({
  repo: z.string().describe('Repository (owner/name)'),
  reviewer: z.string().describe('Who approves the digest'),
  days: z.number().int().min(1).default(7).describe('Days to look back')
})
type Params = z.infer<typeof Params>

export class WeeklyDigest extends WorkflowEntrypoint<{}, Params> {
  static params = Params

  async run(event: WorkflowEvent<Params>, step: WorkflowStep) {
    const prs = await step.do(
      'fetch merged PRs',
      { retries: { limit: 3, delay: '10 seconds', backoff: 'exponential' }, timeout: '2 minutes' },
      async () => {
        const res = await fetch(\`https://api.github.com/repos/\${event.payload.repo}/pulls?state=closed\`)
        if (res.status === 404) throw new NonRetryableError('No such repository')
        if (!res.ok) throw new Error(\`GitHub answered \${res.status}\`)
        return (await res.json()).map((pr: { number: number; title: string }) => ({ number: pr.number, title: pr.title }))
      }
    )
    const digest = await step.do('write digest', async () => prs.map((pr) => \`#\${pr.number} \${pr.title}\`).join('\\n'))
    const answer = await step.waitForEvent<{ approved: boolean }>('approval', {
      type: 'approved',
      timeout: '3 days',
      schema: z.object({ approved: z.boolean().describe('Post the digest') })
    })
    if (!answer.payload.approved) return { approved: false }
    await step.sleep('cool down', '1 hour')
    return { approved: true, digest }
  }
}
\`\`\`

- Import from \`owlto:workflows\` (\`cloudflare:workers\` also works). It gives
  \`WorkflowEntrypoint\`, \`NonRetryableError\`, \`z\` (zod; \`import { z } from 'zod'\` works
  too) and the types.
- **Declare every input with zod.** \`static params\` (a \`z.object\`) describes the run's
  params; \`waitForEvent\`'s \`schema\` option describes an event's payload. Owlto builds the
  form the user fills in from them (to run the workflow from its tab, or answer a wait),
  refuses params and events that do not match, and fills in \`.default()\` values. Label each
  field with \`.describe()\`, and keep to JSON values: strings, numbers, booleans, enums,
  arrays, objects.
- Export exactly one class that extends \`WorkflowEntrypoint\`, or make it the default export.
- \`step.do(name, [config], callback)\` runs the callback once and stores its result.
  \`config\` is \`{ retries: { limit, delay, backoff: 'constant' | 'linear' | 'exponential' }, timeout }\`.
  Defaults: 5 retries starting 10 seconds apart and doubling, 10 minutes per attempt.
  Throw \`NonRetryableError\` to fail at once without retries.
- \`step.sleep(name, duration)\` and \`step.sleepUntil(name, date)\` pause the run.
- \`step.waitForEvent(name, { type, timeout, schema })\` waits for \`control_workflow_run\`
  \`send_event\` with that type (default timeout 24 hours) and returns \`{ payload, timestamp, type }\`.
- Durations are milliseconds or text: "30 seconds", "10 minutes", "2 hours", "1 day".

## Asking an agent from the script

\`claude()\`, \`codex()\`, \`grok()\` (also \`cursor()\`) and \`antigravity()\` (also
\`agy()\`) hand data to one of the user's own coding agents and return its answer to the
code, so a workflow can summarize, classify, extract or rewrite text between ordinary steps.

\`\`\`ts
import { claude, WorkflowEntrypoint } from 'owlto:workflows'

const ticket = await step.do('classify', () =>
  claude<{ label: 'bug' | 'question' | 'feature'; summary: string }>({
    prompt: \`Classify this support ticket and summarize it in one sentence:\\n\\n\${text}\`,
    outputSchema: {
      type: 'object',
      properties: {
        label: { type: 'string', enum: ['bug', 'question', 'feature'] },
        summary: { type: 'string' }
      },
      required: ['label', 'summary']
    },
    instructions: 'Answer in English.',
    model: 'claude-sonnet-5-6',
    timeout: '5 minutes'
  })
)
\`\`\`

- Options: \`prompt\` (required; put the data in it), \`outputSchema\` (a JSON Schema; the
  call then returns a value Owlto checked against it, and the agent fixes a wrong one),
  \`instructions\` (like a system prompt), \`model\` (that agent's model id; its default
  otherwise), \`timeout\` (default: the rest of the step's timeout).
- Without \`outputSchema\` it returns the agent's text.
- Call it **inside \`step.do\`**, one agent call per step: the answer is stored, replays do
  not ask again, and the step's retries cover a failed call. Outside a step it fails.
- The agent only answers. It uses no tools and cannot read files or the web, so give it
  everything it needs in the prompt, and do the fetching and writing in your own steps.
- An agent the user has not connected in Owlto fails the step (and its retries).

## Rules that matter

1. **Replay.** After every sleep, wait, long retry or restart, \`run()\` starts again from
   the top, and each finished step returns its stored result without running again. Code
   outside \`step.do\` must be deterministic: put every side effect (network, files, the
   time, randomness) inside a step.
2. **Stable step names.** Names must be the same on every run, in the same order. Do not
   build names from the time or random values. The same name twice is fine.
3. **JSON only.** Step results, params and the run's return value are JSON, at most 1 MiB
   each. Return what later steps need, not whole pages.
4. **One file.** Use Node built-ins (\`node:fs\`, \`node:path\`, ...) and \`fetch\`. npm
   packages and other local files cannot be imported. Plain TS types are fine; enums,
   namespaces and parameter properties are not.
5. **Full access.** A script runs as plain Node with the user's access, whatever your own
   permission is. Write only what the user asked for; never delete or overwrite their
   files unless that is the job, and never put secrets in the script or its params.
6. An agent call costs the user's agent usage; ask only what the job needs, and never
   call one in a loop over many items without the user agreeing to it.
7. \`console.log\` lines show in the run's log (\`workflow_runs\` with a run id).

## How to work

1. \`list_workflows\`. If one fits, \`read_workflow\` it and run it; change it only if needed.
2. Pick a short kebab-case name (\`weekly-pr-digest\`) and a one-line description.
3. Write the script, save it. \`save_workflow\` checks that it compiles and loads; fix and
   save again if it does not.
4. Run it once with real params when the user wants it now, and tell the user the name so
   they can ask for it again later. The user sees saved workflows in Owlto's Owlto Workflow tab, where they can also run them by hand.
`

/** The skill connected agents get while Settings → Features → Owlto Workflow is on. */
export const WORKFLOWS_SKILL: BuiltinSkill = {
  name: WORKFLOWS_SKILL_NAME,
  files: { 'SKILL.md': SKILL_MD }
}
