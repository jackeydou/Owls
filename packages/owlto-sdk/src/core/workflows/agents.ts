import { randomUUID } from 'node:crypto'
import type { WorkflowAgentName, WorkflowAgentRequest, WorkflowAgentRunner } from '@owlto/workflows'
import type { AgentProvider } from '../../shared/agents.js'
import type { SessionItem } from '../../shared/app.js'
import type { UsageEntry } from '../../shared/usage-stats.js'
import { jsonAnswerTool } from '../router/answer-tool.js'
import type { EphemeralEngineFactory } from '../router/engines/factory.js'
import type { RouterTool } from '../router/tools.js'

/** Bump when WORKFLOW_AGENT_INSTRUCTIONS changes. */
export const WORKFLOW_AGENT_PROMPT_VERSION = 1

export const WORKFLOW_AGENT_INSTRUCTIONS = `You answer one request from an Owlto workflow, a script the user saved in Owlto that runs on its own and uses your answer as data in its next steps. No person reads your answer. When you have an answer tool, give your answer only by calling it exactly once, then stop. Otherwise reply with only your answer as your message, with nothing before or after it: no greeting, no explanation, no Markdown fence around it. Do not use any other tool, and do not read, run, or change anything on the computer; everything you need is in the request. If the request comes with instructions from the workflow, follow them unless they ask you to break these rules.`

/** Which of the user's agents each script function asks. */
export const WORKFLOW_AGENT_PROVIDERS: Record<WorkflowAgentName, AgentProvider> = {
  claude: 'claude-code',
  codex: 'codex',
  grok: 'cursor',
  antigravity: 'antigravity'
}

const NOT_CONNECTED: Record<WorkflowAgentName, string> = {
  claude: 'Claude Code is not connected in Owlto.',
  codex: 'Codex is not connected in Owlto.',
  grok: 'Grok Build is not connected in Owlto.',
  antigravity: 'Antigravity is not connected in Owlto.'
}

const nonRetryable = (message: string) =>
  Object.assign(new Error(message), { name: 'NonRetryableError' })

export type WorkflowAgentDeps = {
  engine: EphemeralEngineFactory
  recordUsage?: (entry: UsageEntry) => void
}

/**
 * Runs a workflow's `claude()`, `codex()`, `grok()` and `antigravity()` calls on the user's
 * own agents: one turn with no tools but, with an output schema, an `answer` tool whose
 * input is that shape. A failure to connect is retried like any step failure; a schema
 * Owlto cannot read is not.
 */
export function workflowAgentRunner(deps: WorkflowAgentDeps): WorkflowAgentRunner {
  return async (request, signal) => {
    const provider = WORKFLOW_AGENT_PROVIDERS[request.agent]
    if (!provider) throw nonRetryable(`Unknown agent "${request.agent}".`)
    let answer: (() => { value: unknown } | null) | null = null
    const tools: RouterTool[] = []
    if (request.outputSchema) {
      let built: ReturnType<typeof jsonAnswerTool>
      try {
        built = jsonAnswerTool(request.outputSchema, {
          value: 'Your answer, in the shape the workflow asked for.',
          description: 'Give your answer to the workflow. Call it once; your turn ends after it.',
          next: 'Stop now; the workflow has your answer.'
        })
      } catch (error) {
        throw nonRetryable(`${request.agent}(): ${(error as Error).message}`)
      }
      tools.push(built.tool)
      answer = built.answer
    }
    const engine = deps.engine({ provider, model: request.model, tools })
    if ('code' in engine) throw new Error(NOT_CONNECTED[request.agent])
    if (signal.aborted) throw new Error('The agent call was stopped.')
    const abort = () => engine.abort()
    signal.addEventListener('abort', abort, { once: true })
    const texts = new Map<string, string>()
    try {
      const outcome = await engine.run(
        { batchId: randomUUID(), text: requestText(request), attachments: [], native: null },
        {
          item: (item: SessionItem) => {
            if (item.kind === 'assistant') texts.set(item.id, item.text)
          },
          usage: (usage) =>
            deps.recordUsage?.({
              ...usage,
              agent: provider,
              role: 'workflow',
              projectId: null,
              workerId: null
            })
        }
      )
      if (signal.aborted) throw new Error('The agent call was stopped.')
      if (outcome.status === 'failed')
        throw new Error(outcome.error?.message || `${request.agent}() failed.`)
      if (answer) {
        const kept = answer()
        if (kept) return kept.value
        throw new Error(`${request.agent}() finished without an answer in the output schema.`)
      }
      const text = [...texts.values()].filter(Boolean).join('\n\n').trim()
      if (!text) throw new Error(`${request.agent}() finished without an answer.`)
      return text
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }
}

function requestText(request: WorkflowAgentRequest): string {
  const from = `From workflow "${request.workflowName}".`
  return request.instructions
    ? `${from}\n\nInstructions from the workflow:\n${request.instructions}\n\nRequest:\n${request.prompt}`
    : `${from}\n\nRequest:\n${request.prompt}`
}
