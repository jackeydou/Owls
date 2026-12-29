import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type OutlineNode, outlineWorkflow } from '../src/index.js'

const SCRIPT = `import { WorkflowEntrypoint, claude } from 'owlto:workflows'

type Params = { urls: string[]; notify?: boolean }

export class Digest extends WorkflowEntrypoint {
  async run(event: { payload: Params }, step: any) {
    const pages = await Promise.all(
      event.payload.urls.map((url) => step.do(\`fetch \${url}\`, () => fetch(url)))
    )
    const summary = await step.do('summarize', async () =>
      claude({ prompt: 'Summarize', outputSchema: { type: 'object' } })
    )
    if (event.payload.notify) {
      await this.notify(step)
    } else {
      await step.sleep('cool down', '1 hour')
    }
    try {
      await step.waitForEvent('approve', { type: 'approved', timeout: '1 day' })
    } catch {
      await step.do('give up', async () => null)
    }
    return { pages, summary }
  }

  async notify(step: any) {
    await step.do('send mail', async () => true)
  }
}
`

const names = (nodes: OutlineNode[]): string[] =>
  nodes.flatMap((node) => {
    if (node.kind === 'step') return [`${node.type}:${node.name}`]
    if (node.kind === 'branch') return [...names(node.ifTrue), ...names(node.ifFalse)]
    if (node.kind === 'loop') return names(node.body)
    if (node.kind === 'parallel') return node.branches.flatMap(names)
    return [...names(node.body), ...names(node.handler)]
  })

test('outline reads steps, branches, parallel loops, try blocks and helpers', () => {
  const outline = outlineWorkflow('ts', SCRIPT)
  assert.ok(outline.ok)
  assert.equal(outline.className, 'Digest')
  assert.deepEqual(
    outline.steps.map((node) => node.kind),
    ['loop', 'step', 'branch', 'try']
  )
  const [loop, summarize, branch, attempt] = outline.steps
  assert.ok(loop.kind === 'loop' && loop.parallel)
  assert.ok(summarize.kind === 'step')
  assert.deepEqual(summarize.agents, ['claude'])
  // strip mode keeps positions, so the line is the source line.
  assert.equal(summarize.line, 10)
  assert.ok(branch.kind === 'branch')
  assert.deepEqual(names(branch.ifTrue), ['do:send mail'])
  assert.deepEqual(names(branch.ifFalse), ['sleep:cool down'])
  assert.ok(attempt.kind === 'try')
  assert.deepEqual(names(attempt.body), ['waitForEvent:approve'])
  assert.deepEqual(names(attempt.handler), ['do:give up'])
  assert.deepEqual(names([loop]), ['do:fetch ${url}'])
})

test('outline reports a syntax error instead of throwing', () => {
  const outline = outlineWorkflow('js', 'export class X extends {')
  assert.equal(outline.ok, false)
})

test('a helper that calls itself stops at the depth limit', () => {
  const outline = outlineWorkflow(
    'js',
    `export class Loop { async run(e, step) { await this.again(step) }
     async again(step) { await step.do('tick', () => 1); await this.again(step) } }`
  )
  assert.ok(outline.ok)
  assert.ok(names(outline.steps).length <= 4)
  assert.ok(names(outline.steps).every((name) => name === 'do:tick'))
})
