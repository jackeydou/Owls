# Workflows

Durable workflow scripts that agents write once and run again. The authoring syntax is
Cloudflare Workflows' (`WorkflowEntrypoint`, `step.do`, `step.sleep`, `step.sleepUntil`,
`step.waitForEvent`, `NonRetryableError`), and the engine runs inside Owlto with no
Cloudflare dependency.

## Packages

| Package | What it holds |
| --- | --- |
| `packages/owlto-workflows-sdk` (`@owlto/workflows-sdk`) | What a script imports: `WorkflowEntrypoint`, the step and event types, `NonRetryableError`, durations and the default step config. No runtime dependencies. |
| `packages/owlto-workflows` (`@owlto/workflows`) | The engine: schema and store for its own SQLite database, script compiler, the worker thread runner (`src/runner/worker.ts`), the per-run executor and the scheduler (`WorkflowEngine`). |
| `packages/owlto-sdk/src/core/workflows/` | Owlto's use of it: `WorkflowService` (database location, finished-run delivery) and the Router and worker tools. |

Hosts build `@owlto/workflows/runner` as its own file and pass its path in
`CorePlatform.workflows.runnerEntry`: `out/main/workflows/runner.js` in the Electron app
(`electron.vite.config.ts`), `dist/workflow-runner.mjs` on the server
(`apps/owlto-server/scripts/build.mjs`). A host that leaves `workflows` out gets no
workflow tools.

## Storage

`<dataRoot>/workflows/workflows.db` is the engine's own database, never `owlto.db`. It
keeps its schema version in `PRAGMA user_version`; migrations in `src/database.ts` are
append-only. Tables: `workflows` and `workflow_versions` (every saved source, so an
instance replays the version it started on), `instances`, `steps`, `events`, `logs` (the
newest 500 lines per instance). Schema 2 adds `workflow_versions.params_schema` and
`steps.event_type` / `steps.input_schema` (see Inputs). Compiled scripts go in `<dataRoot>/workflows/build/<hash>.mjs`
and are rebuilt from the database when missing.

## How a run works

1. `saveWorkflow` compiles the script (TypeScript through Node's `stripTypeScriptTypes`,
   SDK imports rewritten to a shim), loads it in a worker thread to check it exports one
   `WorkflowEntrypoint` subclass, then stores it as the next version.
2. `create` stores a `queued` instance. At most four run at once.
3. Each start of `run` gets a fresh worker thread. Every step call goes to the engine,
   which answers from the `steps` table (a stored result or error) or tells the thread to
   run the callback (`attempt` n) and stores what it returns.
4. A retry delay or sleep of at most 30 seconds waits in the thread. Anything longer, and
   every `waitForEvent` without a stored event, suspends the run: steps already running
   finish and are stored, the thread ends, and the instance is `waiting` with a wake time
   and the event types it waits for. A timer or `sendEvent` queues it again and `run`
   replays from the top.
5. Quitting stops all threads. At the next start, instances that were `running` are queued
   again; steps that were mid-flight run again (at-least-once, as on Cloudflare).

Step keys are `<type>:<name>:<count>`, so the same name twice in one run is fine but names
must not change between replays. Values are JSON, at most 1 MiB.

## Agent tools

The tools come and go with Settings → Features → Owlto Workflow (`features.workflows`, off
by default). The switch alone decides: the worker's permission does not, so a read-only or
auto worker gets them too. A script still runs as plain Node with the user's access, and the
switch's description says so. Turning it off hides the tools and the tab; saved workflows,
their runs and the engine stay.

- Every worker: `save_workflow` (from a file it wrote or inline source), `read_workflow`,
  `list_workflows`, `run_workflow`, `workflow_runs`, `control_workflow_run` (send_event,
  pause, resume, terminate, restart), `delete_workflow`.
- The Router: the same without `save_workflow` and `delete_workflow`. It runs saved
  workflows and dispatches a worker to write a new one.

With the switch on, connected coding agents also get the bundled `owlto-workflows` skill
(`packages/owlto-sdk/src/core/workflows/skill.ts`), which teaches the script syntax, the
replay rules and the tools. It goes out like the Skills & MCP skills (see
`docs/SKILLS_MCP.md`, Built-in skills) and is removed when the switch is turned off.

A run belongs to the thread and agent that started it. When it ends on its own (complete
or errored), the worker gets the result as its next message, or the Router gets a
`workflow_run` inbox event when the worker is gone or the Router started it.

## Owlto Workflow tab

The right sidebar's "Owlto Workflow" tab (`rightPanel: 'workflows'`) lists saved workflows
with their version, description, running count and last run, and can delete one.
A row opens the workflow:

- **Flow**: an SVG chart of the script's steps. `outlineWorkflow()`
  (`packages/owlto-workflows/src/outline.ts`) parses the source with acorn after stripping
  types and finds `step.do` / `sleep` / `sleepUntil` / `waitForEvent` calls, the `if`,
  loop, `Promise.all` and `try` around them, agent calls inside a step, and `this.helper(step)`
  methods (inlined up to three deep). It is static: a step whose name is computed shows the
  expression, and branches show both sides. Boxes are colored from the newest run's steps.
  Clicking a step opens the code at its line.
- **Code**: the saved source.
- **Run**: starts a run by hand. With `static params` it opens a form built from the params
  schema; without, it starts at once with `{}`. A hand-started run has no owner thread, so
  nobody gets a message when it ends; it shows in the tab.
- **Waits**: while the newest run waits on a `waitForEvent` that has a `schema`, a form for
  that event's payload sends it (`workflows.sendEvent`).

The forms (`apps/owlto-client/src/renderer/src/workflows/SchemaForm.tsx`) cover zod's JSON
Schema output for JSON values: objects (nested as groups), strings (enum → select; `email`,
`uri`, `date`, `date-time` formats), numbers and integers, booleans (switch), arrays (rows;
an array of enum values is a set of toggles), nullable fields. A field's label is its
`.describe()` text, else its key. Anything else is a JSON text field. The value is checked
with `z.fromJSONSchema` before it is sent.

IPC: `workflows.list` / `detail` / `run` / `sendEvent` / `remove`
(`packages/owlto-sdk/src/core/workflows/ipc.ts`); the tab refreshes on
`owlto:workflows-changed`, which the engine's `changed` callback sends at most every 500 ms.

## Inputs

Scripts declare inputs with zod (`z` from `owlto:workflows`; `import { z } from 'zod'` is
rewritten to the same instance): `static params = z.object({...})` on the class, and
`schema` on `step.waitForEvent`. Both are Owlto-only.

- Saving inspects the script in a runner thread, converts `static params` with
  `z.toJSONSchema(schema, { io: 'input' })` (fields with defaults are optional) and stores it
  on the version. Not a zod schema, or not representable as JSON Schema, fails the save.
- `engine.create` checks params against the stored schema with `z.fromJSONSchema` and throws
  `invalid` with the issues, so agents and the tab hear why before anything is queued. The
  runner parses again with the script's own schema, which fills in defaults and transforms,
  and `event.payload` is the parsed value.
- A `waitForEvent` with a `schema` stores the event type and JSON Schema on its step row.
  `sendEvent` checks the payload against every waiting step for that type; the runner
  parses the received payload with the zod schema too (an event sent before the wait began
  is only checked there).
- `read_workflow` shows `paramsSchema`; `list_workflow_runs` shows a waiting step's
  `waitsFor` and `payloadSchema`.

## Asking agents from a script

Owlto-only (Cloudflare has no equivalent): `claude()`, `codex()`, `grok()` (alias `cursor()`),
`antigravity()` (alias `agy()`) and `agent(name, options)` from `owlto:workflows`.
Options: `prompt`, `outputSchema` (JSON Schema), `instructions`, `model`, `timeout`.

- The runner refuses a call outside a `step.do` callback (`NonRetryableError`), so every
  answer is stored and replays never ask again. The default timeout is what is left of the
  step's own timeout.
- The worker thread sends `{ type: 'agent' }` to the executor, which calls the engine's
  `agents` runner with an `AbortSignal` that fires on timeout or when the run stops
  (terminate, pause, quit); the answer comes back as `agentReply`.
- In Owlto hosts the runner is `workflowAgentRunner` (`packages/owlto-sdk/src/core/workflows/agents.ts`):
  one ephemeral turn on that agent (`ephemeralEngineFactory`, cwd
  `<dataRoot>/workflows/agents`) with `WORKFLOW_AGENT_INSTRUCTIONS` and no tools, plus the
  shared `answer` tool (`router/answer-tool.ts`, also used by mini apps' `owlto.ai.json`)
  when there is an output schema. Usage is recorded with role `workflow`.
- A missing connection is an ordinary (retried) error; a schema Owlto cannot read is not
  retried. Grok Build and Antigravity keep their sessions in that folder, as ACP has no
  ephemeral option.

## Not built yet

- Pausing or stopping runs from the tab, and a run's step-by-step view.
- Workflow tools for the server CLI.
- Bindings in `env` (for example starting another workflow from a script) and `restart`
  from a given step.
- A packaged Electron build has not been checked yet. Electron supports asar in worker
  threads since 18, so the runner should load from `app.asar`.
