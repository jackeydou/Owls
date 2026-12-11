import {
  type Announcements,
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  type ScreenReaderInstructions,
  useSensor,
  useSensors
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { cn } from '@renderer/lib/utils'
import type { ReactNode } from 'react'
import { GripVerticalIcon } from './icons'

/** Text for screen readers; dnd-kit's own is English only. */
export type LadderCopy = {
  /** Names the drag handle, e.g. "Reorder Codex". */
  reorder(label: string): string
  instructions: string
  picked(label: string): string
  moved(label: string, position: number): string
  dropped(label: string, position: number): string
  canceled(label: string): string
}

export type LadderItem = {
  id: string
  /** Names the row for the drag handle and screen reader announcements. */
  label: string
  content: ReactNode
}

function LadderRow({
  item,
  rank,
  copy,
  disabled
}: {
  item: LadderItem
  rank: number
  copy: LadderCopy
  disabled: boolean
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: item.id, disabled })
  return (
    <li
      ref={setNodeRef}
      className={cn('owlto-ladder-row', isDragging && 'dragging')}
      style={{
        transform: transform ? `translate3d(0, ${transform.y}px, 0)` : undefined,
        transition
      }}
    >
      <span className="owlto-ladder-rank" aria-hidden="true">
        {rank}
      </span>
      <div className="owlto-ladder-card">
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="owlto-ladder-grip"
          aria-label={copy.reorder(item.label)}
          disabled={disabled}
          {...attributes}
          {...listeners}
        >
          <GripVerticalIcon size={15} />
        </button>
        <div className="owlto-ladder-content">{item.content}</div>
      </div>
    </li>
  )
}

/**
 * Cards that take turns, first at the top: each carries its number, a line joins them, and
 * dragging a card's handle changes the order. Hands back the ids in their new order.
 */
export function Ladder({
  items,
  copy,
  label,
  header,
  disabled = false,
  onReorder
}: {
  items: LadderItem[]
  copy: LadderCopy
  /** Names the list for screen readers. */
  label: string
  /** Column titles above the cards, laid out by the caller. */
  header?: ReactNode
  disabled?: boolean
  onReorder(ids: string[]): void
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
  const name = (id: string | number) => items.find((i) => i.id === id)?.label ?? String(id)
  const position = (id: string | number) => items.findIndex((i) => i.id === id) + 1
  const announcements: Announcements = {
    onDragStart: ({ active }) => copy.picked(name(active.id)),
    onDragOver: ({ active, over }) =>
      over ? copy.moved(name(active.id), position(over.id)) : undefined,
    onDragEnd: ({ active, over }) =>
      over ? copy.dropped(name(active.id), position(over.id)) : copy.canceled(name(active.id)),
    onDragCancel: ({ active }) => copy.canceled(name(active.id))
  }
  const instructions: ScreenReaderInstructions = { draggable: copy.instructions }
  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return
    const moved = arrayMove(items, position(active.id) - 1, position(over.id) - 1)
    onReorder(moved.map((i) => i.id))
  }
  return (
    <div className={cn('owlto-ladder', disabled && 'disabled')}>
      {header ? <div className="owlto-ladder-header">{header}</div> : null}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        accessibility={{ announcements, screenReaderInstructions: instructions }}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
          <ol aria-label={label}>
            {items.map((item, index) => (
              <LadderRow
                key={item.id}
                item={item}
                rank={index + 1}
                copy={copy}
                disabled={disabled}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
    </div>
  )
}

/** The cards not in the ladder, in a dashed tray under it. */
export function LadderShelf({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="owlto-ladder-shelf">
      <span className="owlto-ladder-rank empty" aria-hidden="true" />
      <ul aria-label={label}>{children}</ul>
    </div>
  )
}
