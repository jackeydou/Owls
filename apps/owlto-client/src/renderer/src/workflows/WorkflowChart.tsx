import type {
  WorkflowOutlineNode,
  WorkflowOutlineStep,
  WorkflowRunStep
} from '@owlto/sdk/shared/workflows'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** Sizes in SVG units, which are CSS pixels at 100%. */
const BOX_W = 196
const BOX_H = 44
const GAP = 22
const PAD = 12
const HEAD = 24
const COLUMN_GAP = 16
const CHAR_W = 6.6

type Mark = WorkflowRunStep['status']
type Layout = { w: number; h: number; draw: (x: number, y: number) => ReactNode }
type Copy = {
  start: string
  end: string
  yes: string
  no: string
  each: (label: string) => string
  parallelEach: (label: string) => string
  parallel: string
  attempt: string
  onError: string
  kind: (step: WorkflowOutlineStep) => string
}

const fit = (text: string, width: number) => {
  const max = Math.max(4, Math.floor(width / CHAR_W))
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/**
 * A vertical line, or one that eases sideways in an S-curve when the ends are not above
 * each other. The curve is centered where an elbow would turn and spans a band that grows
 * with the sideways distance, so long joins stay straight and clear of the boxes beside them.
 */
function edge(x1: number, y1: number, x2: number, y2: number, key: string, arrow = true) {
  let d = `M${x1},${y1} V${y2}`
  if (x1 !== x2) {
    const mid = (y1 + y2) / 2
    const band = Math.min(Math.abs(y2 - y1), Math.max(32, Math.abs(x2 - x1) * 0.5))
    const top = mid - band / 2
    const bottom = mid + band / 2
    // Control points straight above and below keep the line vertical where it meets a box.
    d = `M${x1},${y1} V${top} C${x1},${mid} ${x2},${mid} ${x2},${bottom} V${y2}`
  }
  return (
    <path
      key={key}
      d={d}
      className="workflow-chart-edge"
      markerEnd={arrow ? 'url(#workflow-chart-arrow)' : undefined}
    />
  )
}

function stepLayout(
  step: WorkflowOutlineStep,
  key: string,
  copy: Copy,
  mark: (step: WorkflowOutlineStep) => Mark | null,
  onStep: (step: WorkflowOutlineStep) => void
): Layout {
  const status = mark(step)
  return {
    w: BOX_W,
    h: BOX_H,
    draw: (x, y) => (
      // biome-ignore lint/a11y/useSemanticElements: an SVG group cannot be a button element
      <g
        key={key}
        className="workflow-chart-step"
        data-type={step.type}
        data-status={status ?? undefined}
        role="button"
        tabIndex={0}
        aria-label={`${step.name}, ${copy.kind(step)}`}
        onClick={() => onStep(step)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onStep(step)
          }
        }}
      >
        <rect x={x} y={y} width={BOX_W} height={BOX_H} rx={6} />
        <text x={x + 10} y={y + 18} className="workflow-chart-name">
          {fit(step.name, BOX_W - 20)}
        </text>
        <text x={x + 10} y={y + 34} className="workflow-chart-kind">
          {fit(copy.kind(step), BOX_W - 20)}
        </text>
      </g>
    )
  }
}

function sequence(nodes: WorkflowOutlineNode[], key: string, ctx: Context): Layout {
  const parts = nodes.map((node, index) => layout(node, `${key}.${index}`, ctx))
  if (!parts.length) return { w: 0, h: 0, draw: () => null }
  const w = Math.max(...parts.map((p) => p.w))
  const h = parts.reduce((sum, p) => sum + p.h, 0) + GAP * (parts.length - 1)
  return {
    w,
    h,
    draw: (x, y) => {
      const out: ReactNode[] = []
      let top = y
      parts.forEach((part, index) => {
        if (index > 0) out.push(edge(x + w / 2, top - GAP, x + w / 2, top, `${key}.e${index}`))
        out.push(part.draw(x + (w - part.w) / 2, top))
        top += part.h + GAP
      })
      return <g key={key}>{out}</g>
    }
  }
}

/** Side-by-side columns that split from one point and join again below them. */
function columns(
  lanes: { label: string | null; nodes: WorkflowOutlineNode[] }[],
  key: string,
  ctx: Context
): Layout {
  const parts = lanes.map((lane, index) => ({
    label: lane.label,
    body: sequence(lane.nodes, `${key}.c${index}`, ctx)
  }))
  const labelH = parts.some((p) => p.label) ? 16 : 0
  const widths = parts.map((p) => Math.max(p.body.w, 48))
  const w = widths.reduce((sum, width) => sum + width, 0) + COLUMN_GAP * (parts.length - 1)
  const inner = Math.max(...parts.map((p) => p.body.h), 0)
  const h = GAP + labelH + inner + GAP
  return {
    w,
    h,
    draw: (x, y) => {
      const out: ReactNode[] = []
      const mid = x + w / 2
      let left = x
      parts.forEach((part, index) => {
        const width = widths[index] as number
        const cx = left + width / 2
        const top = y + GAP + labelH
        if (part.label)
          out.push(
            <text
              // biome-ignore lint/suspicious/noArrayIndexKey: lanes are fixed by the outline, so the position is the identity
              key={`${key}.l${index}`}
              x={cx + 6}
              y={y + GAP + 10}
              className="workflow-chart-lane"
            >
              {part.label}
            </text>
          )
        out.push(edge(mid, y, cx, part.body.h ? top : y + h, `${key}.in${index}`, !!part.body.h))
        if (part.body.h) {
          out.push(part.body.draw(left + (width - part.body.w) / 2, top))
          out.push(edge(cx, top + part.body.h, mid, y + h, `${key}.out${index}`, false))
        }
        left += width + COLUMN_GAP
      })
      return <g key={key}>{out}</g>
    }
  }
}

/** A labeled frame around a part of the flow: a loop or a try block. */
function frame(
  title: string,
  body: Layout,
  key: string,
  kind: string,
  extra?: Layout & { title: string }
): Layout {
  const w = Math.max(body.w, extra?.w ?? 0, fit(title, 400).length * CHAR_W) + PAD * 2
  const h = HEAD + body.h + PAD + (extra ? HEAD + extra.h + PAD : 0)
  return {
    w,
    h,
    draw: (x, y) => (
      <g key={key} className="workflow-chart-frame" data-kind={kind}>
        <rect x={x} y={y} width={w} height={h} rx={8} />
        <text x={x + PAD} y={y + 16} className="workflow-chart-frame-title">
          {fit(title, w - PAD * 2)}
        </text>
        {body.draw(x + (w - body.w) / 2, y + HEAD)}
        {extra ? (
          <>
            <line
              x1={x}
              x2={x + w}
              y1={y + HEAD + body.h + PAD}
              y2={y + HEAD + body.h + PAD}
              className="workflow-chart-divider"
            />
            <text
              x={x + PAD}
              y={y + HEAD + body.h + PAD + 16}
              className="workflow-chart-frame-title"
            >
              {fit(extra.title, w - PAD * 2)}
            </text>
            {extra.draw(x + (w - extra.w) / 2, y + HEAD + body.h + PAD + HEAD)}
          </>
        ) : null}
      </g>
    )
  }
}

/** A rounded label the flow passes through: start, end, or a branch's condition. */
function pill(text: string, key: string, kind: string): Layout {
  const label = fit(text, BOX_W)
  const w = Math.max(56, label.length * CHAR_W + 20)
  return {
    w,
    h: 24,
    draw: (x, y) => (
      <g key={key} className="workflow-chart-pill" data-kind={kind}>
        <rect x={x} y={y} width={w} height={24} rx={12} />
        <text x={x + w / 2} y={y + 16}>
          {label}
        </text>
      </g>
    )
  }
}

type Context = {
  copy: Copy
  mark: (step: WorkflowOutlineStep) => Mark | null
  onStep: (step: WorkflowOutlineStep) => void
}

function layout(node: WorkflowOutlineNode, key: string, ctx: Context): Layout {
  switch (node.kind) {
    case 'step':
      return stepLayout(node, key, ctx.copy, ctx.mark, ctx.onStep)
    case 'branch': {
      const head = pill(node.label, `${key}.p`, 'branch')
      const split = columns(
        [
          { label: ctx.copy.yes, nodes: node.ifTrue },
          { label: ctx.copy.no, nodes: node.ifFalse }
        ],
        `${key}.s`,
        ctx
      )
      const w = Math.max(head.w, split.w)
      return {
        w,
        h: head.h + split.h,
        draw: (x, y) => (
          <g key={key}>
            {head.draw(x + (w - head.w) / 2, y)}
            {split.draw(x + (w - split.w) / 2, y + head.h)}
          </g>
        )
      }
    }
    case 'loop':
      return frame(
        (node.parallel ? ctx.copy.parallelEach : ctx.copy.each)(node.label),
        sequence(node.body, `${key}.b`, ctx),
        key,
        'loop'
      )
    case 'parallel':
      return frame(
        ctx.copy.parallel,
        columns(
          node.branches.map((nodes) => ({ label: null, nodes })),
          `${key}.c`,
          ctx
        ),
        key,
        'parallel'
      )
    case 'try':
      return frame(ctx.copy.attempt, sequence(node.body, `${key}.b`, ctx), key, 'try', {
        ...sequence(node.handler, `${key}.h`, ctx),
        title: ctx.copy.onError
      })
  }
}

const statusKey = (type: string, name: string) =>
  `${type === 'sleepUntil' ? 'sleep' : type}:${name}`

/** Order in which a step's runs are summed up: the worst one shows. */
const MARK_ORDER: Mark[] = ['errored', 'retrying', 'running', 'waiting', 'complete']

/**
 * Finds a run's status for an outline step. A template name such as `group ${mod}` matches
 * every run step it can produce; the most pressing status among them wins.
 */
function marker(runSteps: WorkflowRunStep[] | null): (step: WorkflowOutlineStep) => Mark | null {
  const exact = new Map((runSteps ?? []).map((s) => [statusKey(s.type, s.name), s.status]))
  return (step) => {
    const hit = exact.get(statusKey(step.type, step.name))
    if (hit || !runSteps || !step.name.includes('${')) return hit ?? null
    const pattern = new RegExp(
      `^${step.name
        .split(/\$\{[^}]*\}/)
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*')}$`
    )
    const type = statusKey(step.type, '')
    const found = runSteps
      .filter((s) => statusKey(s.type, '') === type && pattern.test(s.name))
      .map((s) => s.status)
    return MARK_ORDER.find((status) => found.includes(status)) ?? null
  }
}

/**
 * The workflow's steps as a flow chart, from start to end: steps as boxes, conditions split
 * into yes/no columns, loops, parallel groups and try blocks as frames. With a run, each step
 * it reached is marked with how it ended.
 */
export function WorkflowChart({
  steps,
  runSteps,
  onStep
}: {
  steps: WorkflowOutlineNode[]
  runSteps: WorkflowRunStep[] | null
  onStep: (step: WorkflowOutlineStep) => void
}) {
  const { t } = useTranslation()
  const mark = marker(runSteps)
  const copy: Copy = {
    start: t('workflows.chart.start'),
    end: t('workflows.chart.end'),
    yes: t('workflows.chart.yes'),
    no: t('workflows.chart.no'),
    each: (label) => t('workflows.chart.each', { label }),
    parallelEach: (label) => t('workflows.chart.parallelEach', { label }),
    parallel: t('workflows.chart.parallel'),
    attempt: t('workflows.chart.try'),
    onError: t('workflows.chart.onError'),
    kind: (step) => {
      const agents = step.agents.length
        ? ` · ${[...new Set(step.agents)].map((a) => t(`workflows.agent.${a}`)).join(', ')}`
        : ''
      if (step.type === 'do') return `${t('workflows.chart.do')}${agents}`
      if (step.type === 'waitForEvent')
        return t('workflows.chart.wait', { event: step.detail ?? '?' })
      return t(step.type === 'sleep' ? 'workflows.chart.sleep' : 'workflows.chart.sleepUntil', {
        time: step.detail ?? '?'
      })
    }
  }
  const ctx: Context = {
    copy,
    mark,
    onStep
  }
  const start = pill(copy.start, 'start', 'start')
  const body = sequence(steps, 'flow', ctx)
  const end = pill(copy.end, 'end', 'end')
  const parts = body.h ? [start, body, end] : [start, end]
  const w = Math.max(...parts.map((p) => p.w)) + 8
  const h = parts.reduce((sum, p) => sum + p.h, 0) + GAP * (parts.length - 1) + 8
  const drawn: ReactNode[] = []
  let top = 4
  parts.forEach((part, index) => {
    if (index > 0) drawn.push(edge(w / 2, top - GAP, w / 2, top, `top.e${index}`))
    drawn.push(part.draw((w - part.w) / 2, top))
    top += part.h + GAP
  })
  return (
    // biome-ignore lint/a11y/useSemanticElements: an SVG root cannot be a fieldset
    <svg
      className="workflow-chart"
      style={{ maxWidth: w }}
      viewBox={`0 0 ${w} ${h}`}
      role="group"
      aria-label={t('workflows.chart.label')}
    >
      <defs>
        <marker
          id="workflow-chart-arrow"
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0,0 L8,4 L0,8 z" className="workflow-chart-arrowhead" />
        </marker>
      </defs>
      {drawn}
    </svg>
  )
}
