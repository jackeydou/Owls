import { stripTypeScriptTypes } from 'node:module'
import { type Node, parse } from 'acorn'
import type { WorkflowAgentName, WorkflowLanguage } from './types.js'

/** One `step.*` call as the script's source shows it. */
export type OutlineStep = {
  kind: 'step'
  type: 'do' | 'sleep' | 'sleepUntil' | 'waitForEvent'
  /** The step name; a template keeps its `${…}` parts as written. */
  name: string
  /** The duration, the time, or the event type, as written; null for `do`. */
  detail: string | null
  /** Agents the step's callback asks, in source order. */
  agents: WorkflowAgentName[]
  /** The source line; null when compiling the TypeScript moved code around. */
  line: number | null
}

/** The script's step structure, read from its source without running it. */
export type OutlineNode =
  | OutlineStep
  | {
      kind: 'branch'
      label: string
      line: number | null
      ifTrue: OutlineNode[]
      ifFalse: OutlineNode[]
    }
  | { kind: 'loop'; label: string; parallel: boolean; line: number | null; body: OutlineNode[] }
  | { kind: 'parallel'; line: number | null; branches: OutlineNode[][] }
  | { kind: 'try'; line: number | null; body: OutlineNode[]; handler: OutlineNode[] }

export type WorkflowOutline =
  | { ok: true; className: string | null; steps: OutlineNode[] }
  | { ok: false; error: string }

const AGENT_CALLS: Record<string, WorkflowAgentName> = {
  claude: 'claude',
  codex: 'codex',
  grok: 'grok',
  cursor: 'grok',
  antigravity: 'antigravity',
  agy: 'antigravity'
}
const STEP_METHODS = new Set(['do', 'sleep', 'sleepUntil', 'waitForEvent'])
const ITERATORS = new Set(['map', 'forEach', 'flatMap', 'filter', 'reduce', 'some', 'every'])
const LABEL_LIMIT = 60
/** Helper methods followed into, at most this deep, so recursion cannot loop. */
const METHOD_DEPTH = 3

type AnyNode = Node & Record<string, unknown>
type Scope = { step: string; methods: Map<string, AnyNode>; depth: number }

/**
 * Reads the steps of a workflow script from its syntax tree: the `run` method of its
 * `WorkflowEntrypoint` class, the helper methods it calls with `step`, and the branches,
 * loops, `Promise.all` groups and try blocks around steps. A step whose name is computed
 * shows as written. Nothing runs, so this is a sketch of what can happen, not a trace.
 */
export function outlineWorkflow(language: WorkflowLanguage, source: string): WorkflowOutline {
  let code = source
  let exact = true
  try {
    // `strip` keeps every position, so lines match the source; enums and the like need
    // `transform`, which can move them.
    if (language === 'ts') {
      try {
        code = stripTypeScriptTypes(source, { mode: 'strip' })
      } catch {
        code = stripTypeScriptTypes(source, { mode: 'transform' })
        exact = false
      }
    }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
  let program: AnyNode
  try {
    program = parse(code, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      locations: true
    }) as unknown as AnyNode
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
  const found = workflowClass(program)
  if (!found) return { ok: true, className: null, steps: [] }
  const methods = new Map<string, AnyNode>()
  for (const member of found.body)
    if (member.type === 'MethodDefinition' && identifier(member.key))
      methods.set(identifier(member.key) as string, member.value as AnyNode)
  const run = methods.get('run')
  const stepParam = run ? identifier((run.params as AnyNode[])[1]) : null
  if (!run || !stepParam) return { ok: true, className: found.name, steps: [] }
  const text = (node: Node) => label(code.slice(node.start, node.end))
  const outline = new Outliner(text, exact)
  return {
    ok: true,
    className: found.name,
    steps: outline.block(run.body as AnyNode, { step: stepParam, methods, depth: 0 })
  }
}

class Outliner {
  private readonly text: (node: Node) => string
  private readonly exact: boolean

  constructor(text: (node: Node) => string, exact: boolean) {
    this.text = text
    this.exact = exact
  }

  /** The source line, or null where compiling moved the code. */
  private line(node: AnyNode): number | null {
    return this.exact ? line(node) : null
  }

  block(node: AnyNode, scope: Scope): OutlineNode[] {
    const out: OutlineNode[] = []
    this.visit(node, scope, out)
    return out
  }

  private visit(node: AnyNode | null | undefined, scope: Scope, out: OutlineNode[]): void {
    if (!node || typeof node.type !== 'string') return
    switch (node.type) {
      case 'FunctionDeclaration':
      case 'ClassDeclaration':
        return
      case 'IfStatement':
      case 'ConditionalExpression': {
        this.visit(node.test as AnyNode, scope, out)
        const ifTrue = this.block(node.consequent as AnyNode, scope)
        const ifFalse = this.block(node.alternate as AnyNode, scope)
        if (ifTrue.length || ifFalse.length)
          out.push({
            kind: 'branch',
            label: this.text(node.test as Node),
            line: this.line(node),
            ifTrue,
            ifFalse
          })
        return
      }
      case 'LogicalExpression': {
        this.visit(node.left as AnyNode, scope, out)
        const right = this.block(node.right as AnyNode, scope)
        if (right.length)
          out.push({
            kind: 'branch',
            label: `${node.operator === '&&' ? '' : '!'}${this.text(node.left as Node)}`,
            line: this.line(node),
            ifTrue: right,
            ifFalse: []
          })
        return
      }
      case 'ForStatement':
      case 'ForOfStatement':
      case 'ForInStatement':
      case 'WhileStatement':
      case 'DoWhileStatement': {
        const head =
          node.type === 'ForOfStatement' || node.type === 'ForInStatement'
            ? `${this.text(node.left as Node)} ${node.type === 'ForOfStatement' ? 'of' : 'in'} ${this.text(node.right as Node)}`
            : node.type === 'ForStatement'
              ? node.test
                ? this.text(node.test as Node)
                : 'for'
              : this.text(node.test as Node)
        const body = this.block(node.body as AnyNode, scope)
        if (body.length)
          out.push({
            kind: 'loop',
            label: label(head),
            parallel: false,
            line: this.line(node),
            body
          })
        return
      }
      case 'TryStatement': {
        const body = this.block(node.block as AnyNode, scope)
        const handler = this.block((node.handler as AnyNode | null)?.body as AnyNode, scope)
        const finalizer = this.block(node.finalizer as AnyNode, scope)
        if (handler.length) out.push({ kind: 'try', line: this.line(node), body, handler })
        else out.push(...body)
        out.push(...finalizer)
        return
      }
      case 'CallExpression':
        if (this.call(node, scope, out)) return
        break
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
        // A function only defined here runs later or never; its steps are read where a
        // recognized call (an iterator, Promise.all, an IIFE) runs it.
        return
    }
    for (const child of children(node)) this.visit(child, scope, out)
  }

  /** Handles a call that shapes the outline; false lets the caller walk it as usual. */
  private call(node: AnyNode, scope: Scope, out: OutlineNode[]): boolean {
    const callee = node.callee as AnyNode
    const args = node.arguments as AnyNode[]
    const member = callee.type === 'MemberExpression' ? callee : null
    const property = member && !member.computed ? identifier(member.property) : null
    // step.do("name", …)
    if (
      member &&
      identifier(member.object) === scope.step &&
      property &&
      STEP_METHODS.has(property)
    ) {
      out.push(this.step(property as OutlineStep['type'], node, args))
      return true
    }
    // Promise.all([...]) and friends run their parts side by side.
    if (
      member &&
      identifier(member.object) === 'Promise' &&
      property &&
      /^(all|allSettled|race|any)$/.test(property)
    ) {
      const list = args[0]
      if (list?.type === 'ArrayExpression') {
        const branches = (list.elements as (AnyNode | null)[])
          .map((element) => this.runs(element, scope))
          .filter((branch) => branch.length)
        if (branches.length > 1) out.push({ kind: 'parallel', line: this.line(node), branches })
        else out.push(...(branches[0] ?? []))
        return true
      }
      const inner = this.block(list, scope)
      for (const item of inner) out.push(item.kind === 'loop' ? { ...item, parallel: true } : item)
      return true
    }
    // items.map(async (item) => step.do(…)) loops over items.
    if (member && property && ITERATORS.has(property) && isFunction(args[0])) {
      this.visit(member.object as AnyNode, scope, out)
      const body = this.runs(args[0], scope)
      if (body.length)
        out.push({
          kind: 'loop',
          label: label(`${iterParam(args[0])} of ${this.text(member.object as Node)}`),
          parallel: false,
          line: this.line(node),
          body
        })
      return true
    }
    // this.helper(step, …) runs the helper's steps here.
    if (
      member &&
      member.object &&
      (member.object as AnyNode).type === 'ThisExpression' &&
      property &&
      scope.methods.has(property) &&
      scope.depth < METHOD_DEPTH
    ) {
      const method = scope.methods.get(property) as AnyNode
      const at = args.findIndex((arg) => identifier(arg) === scope.step)
      const param = at >= 0 ? identifier((method.params as AnyNode[])[at]) : null
      for (const arg of args) this.visit(arg, scope, out)
      if (param)
        out.push(
          ...this.block(method.body as AnyNode, { ...scope, step: param, depth: scope.depth + 1 })
        )
      return true
    }
    // (async () => { … })()
    if (isFunction(callee)) {
      for (const arg of args) this.visit(arg, scope, out)
      out.push(...this.runs(callee, scope))
      return true
    }
    return false
  }

  /** The steps a function or expression runs when it is called or evaluated. */
  private runs(node: AnyNode | null, scope: Scope): OutlineNode[] {
    if (!node) return []
    if (isFunction(node)) return this.block(node.body as AnyNode, scope)
    return this.block(node, scope)
  }

  private step(type: OutlineStep['type'], node: AnyNode, args: AnyNode[]): OutlineStep {
    const name = args[0] ? stepName(args[0], this.text) : '?'
    let detail: string | null = null
    if (type === 'sleep' || type === 'sleepUntil')
      detail = args[1] ? literal(args[1], this.text) : null
    if (type === 'waitForEvent') {
      const options = args[1]
      const typeProp =
        options?.type === 'ObjectExpression'
          ? (options.properties as AnyNode[]).find((p) => identifier(p.key) === 'type')
          : undefined
      detail = typeProp ? literal(typeProp.value as AnyNode, this.text) : null
    }
    const agents: WorkflowAgentName[] = []
    if (type === 'do') {
      const callback = args[args.length - 1]
      if (callback) collectAgents(callback, agents)
    }
    return { kind: 'step', type, name, detail, agents, line: this.line(node) }
  }
}

function workflowClass(program: AnyNode): { name: string | null; body: AnyNode[] } | null {
  const classes: {
    name: string | null
    body: AnyNode[]
    exported: boolean
    extendsSdk: boolean
  }[] = []
  const add = (node: AnyNode | null | undefined, exported: boolean) => {
    if (!node || (node.type !== 'ClassDeclaration' && node.type !== 'ClassExpression')) return
    const superClass = node.superClass as AnyNode | null
    classes.push({
      name: identifier(node.id) ?? null,
      body: ((node.body as AnyNode).body as AnyNode[]) ?? [],
      exported,
      extendsSdk:
        !!superClass &&
        /WorkflowEntrypoint$/.test(
          identifier(superClass) ??
            (superClass.type === 'MemberExpression' ? (identifier(superClass.property) ?? '') : '')
        )
    })
  }
  for (const statement of program.body as AnyNode[]) {
    if (
      statement.type === 'ExportNamedDeclaration' ||
      statement.type === 'ExportDefaultDeclaration'
    )
      add(statement.declaration as AnyNode, true)
    else add(statement, false)
  }
  const pick =
    classes.find((c) => c.exported && c.extendsSdk) ?? classes.find((c) => c.extendsSdk) ?? null
  return pick ? { name: pick.name, body: pick.body } : null
}

function collectAgents(node: AnyNode, into: WorkflowAgentName[]): void {
  if (node.type === 'CallExpression') {
    const callee = node.callee as AnyNode
    const name = identifier(callee)
    const args = node.arguments as AnyNode[]
    if (name && Object.hasOwn(AGENT_CALLS, name)) into.push(AGENT_CALLS[name] as WorkflowAgentName)
    else if (name === 'agent' && args[0]?.type === 'Literal' && typeof args[0].value === 'string') {
      const agent = AGENT_CALLS[args[0].value]
      if (agent) into.push(agent)
    }
  }
  for (const child of children(node)) collectAgents(child, into)
}

function stepName(node: AnyNode, text: (node: Node) => string): string {
  if (node.type === 'Literal' && typeof node.value === 'string') return label(node.value)
  if (node.type === 'TemplateLiteral') {
    const quasis = node.quasis as AnyNode[]
    const expressions = node.expressions as AnyNode[]
    let joined = ''
    quasis.forEach((quasi, index) => {
      joined += String((quasi.value as { cooked?: string }).cooked ?? '')
      if (expressions[index]) joined += `\${${text(expressions[index])}}`
    })
    return label(joined)
  }
  return text(node)
}

/** Child nodes in source order. */
function children(node: AnyNode): AnyNode[] {
  const found: AnyNode[] = []
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue
    if (Array.isArray(value)) {
      for (const item of value) if (isNode(item)) found.push(item)
    } else if (isNode(value)) found.push(value)
  }
  return found.sort((a, b) => a.start - b.start)
}

const isNode = (value: unknown): value is AnyNode =>
  !!value && typeof value === 'object' && typeof (value as { type?: unknown }).type === 'string'

const isFunction = (node: AnyNode | null | undefined): node is AnyNode =>
  !!node && (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression')

const identifier = (node: unknown): string | null =>
  isNode(node) && node.type === 'Identifier' ? String(node.name) : null

const line = (node: AnyNode) =>
  (node.loc as { start: { line: number } } | undefined)?.start.line ?? 0

function label(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > LABEL_LIMIT ? `${flat.slice(0, LABEL_LIMIT - 1)}…` : flat
}

/** A string literal's value, or the expression as written. */
function literal(node: AnyNode, text: (node: Node) => string): string {
  return node.type === 'Literal' && typeof node.value === 'string' ? node.value : text(node)
}

/** The first parameter of an iterator callback, as written: `item`, `{ id }`, or `item`. */
function iterParam(fn: AnyNode): string {
  const [first] = (fn.params as AnyNode[] | undefined) ?? []
  return first?.type === 'Identifier' ? String(first.name) : 'item'
}
