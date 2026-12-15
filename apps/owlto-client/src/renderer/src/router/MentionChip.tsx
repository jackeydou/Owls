import { providerSchema } from '@owlto/sdk/shared/agents'
import { type MentionChip as Chip, mentionKindSchema } from '@owlto/sdk/shared/mentions'
import { CardsIcon } from '@renderer/components/ui/icons'
import { type Editor, Node } from '@tiptap/core'
import { NodeViewWrapper, type ReactNodeViewProps, ReactNodeViewRenderer } from '@tiptap/react'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { OwlAvatar } from '../app/OwlAvatar'
import { useAppStore } from '../app/store'
import { useOpenCard } from '../cards/CardActions'
import { useCardsStore } from '../cards/store'
import { projectHue } from './activity'
import { ProjectIcon } from './ProjectIcon'
import { useRouterStore } from './store'

/** The icon a chip leads with, the same one its row shows in the `@` menu. */
function ChipIcon({ chip }: { chip: Chip }) {
  const project = useAppStore((s) =>
    chip.kind === 'project' ? s.projects.find((p) => p.id === chip.id) : undefined
  )
  const worker = useRouterStore((s) =>
    chip.kind === 'worker' ? s.workers.find((w) => w.id === chip.id) : undefined
  )
  if (chip.kind === 'agent') {
    const agent = providerSchema.safeParse(chip.id)
    return agent.success ? <OwlAvatar speaker={agent.data} /> : null
  }
  if (chip.kind === 'worker') return worker ? <OwlAvatar speaker={worker.provider} /> : null
  if (chip.kind === 'card') return <CardsIcon size={13} className="router-mention-card" />
  return project ? <ProjectIcon project={project} /> : null
}

function chipStyle(chip: Chip, color: number | null | undefined): CSSProperties | undefined {
  return chip.kind === 'project'
    ? ({ '--owl-c': projectHue(chip.id, color ?? null) } as CSSProperties)
    : undefined
}

/**
 * Something a message names with `@`, as a chip with its own icon: an agent's or a worker's
 * owl, a note's icon, a project's icon. The draft and the sent message show the same chip.
 */
export function MentionChip({ chip }: { chip: Chip }) {
  const color = useAppStore((s) =>
    chip.kind === 'project' ? s.projects.find((p) => p.id === chip.id)?.settings.color : undefined
  )
  return (
    <span className="router-mention" data-kind={chip.kind} style={chipStyle(chip, color)}>
      <ChipIcon chip={chip} />
      <span className="router-mention-label">{chip.label}</span>
    </span>
  )
}

/**
 * A chip in a sent message. A worker's chip opens that worker and a note's chip opens the
 * note, while they still exist; agents and projects only show.
 */
export function SentMentionChip({ chip }: { chip: Chip }) {
  const { t } = useTranslation()
  const showPanel = useRouterStore((s) => s.showPanel)
  const worker = useRouterStore((s) =>
    chip.kind === 'worker'
      ? s.workers.find((w) => w.id === chip.id && w.status !== 'removed')
      : undefined
  )
  const cardExists = useCardsStore(
    (s) => chip.kind === 'card' && s.cards.some((c) => c.id === chip.id)
  )
  const open = useOpenCard()
  const body = <MentionChip chip={chip} />
  if (worker)
    return (
      <button
        type="button"
        className="router-mention-button"
        onClick={() => showPanel({ kind: 'worker', workerId: worker.id })}
      >
        {body}
      </button>
    )
  if (cardExists)
    return (
      <button
        type="button"
        className="router-mention-button"
        aria-label={t('cards.openCard', { title: chip.label })}
        onClick={() => open(chip.id)}
      >
        {body}
      </button>
    )
  return body
}

/**
 * Something named in the draft: a project, a worker, a coding agent, or a note. It stays
 * where it was typed and reads as `@label` in the message. Several of each may be named.
 */
export const MentionNode = Node.create({
  name: 'mention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      kind: { default: 'project', parseHTML: (el) => el.getAttribute('data-kind') },
      id: { default: null, parseHTML: (el) => el.getAttribute('data-id') },
      label: { default: '', parseHTML: (el) => el.getAttribute('data-label') ?? '' }
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-kind][data-id]' }]
  },
  renderHTML({ node }) {
    return [
      'span',
      {
        class: 'router-mention',
        'data-kind': node.attrs.kind,
        'data-id': node.attrs.id,
        'data-label': node.attrs.label
      },
      `@${node.attrs.label}`
    ]
  },
  renderText({ node }) {
    return `@${node.attrs.label}`
  },
  addNodeView() {
    return ReactNodeViewRenderer(MentionView, { as: 'span', className: 'router-mention-node' })
  }
})

function MentionView({ node }: ReactNodeViewProps) {
  const chip = chipOf(node.attrs)
  return (
    <NodeViewWrapper as="span">
      {chip ? <MentionChip chip={chip} /> : `@${String(node.attrs.label)}`}
    </NodeViewWrapper>
  )
}

function chipOf(attrs: Record<string, unknown>): Chip | null {
  const kind = mentionKindSchema.safeParse(attrs.kind)
  const { id, label } = attrs
  if (!kind.success || typeof id !== 'string' || !id || typeof label !== 'string' || !label)
    return null
  return { kind: kind.data, id, label }
}

/** Every chip in the draft, in the order typed, repeats included: the text holds each one. */
export function chipsIn(editor: Editor): Chip[] {
  const found: Chip[] = []
  editor.state.doc.descendants((node) => {
    if (node.type.name !== 'mention') return
    const chip = chipOf(node.attrs)
    if (chip) found.push(chip)
  })
  return found
}
