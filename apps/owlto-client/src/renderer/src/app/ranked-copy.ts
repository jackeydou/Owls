import type { LadderCopy } from '@renderer/components/ui/ladder'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

/** Screen reader text for the drag-to-order lists. */
export function useRankedCopy(): LadderCopy {
  const { t } = useTranslation()
  return useMemo(
    () => ({
      reorder: (name) => t('rankedList.reorder', { name }),
      instructions: t('rankedList.instructions'),
      picked: (name) => t('rankedList.picked', { name }),
      moved: (name, position) => t('rankedList.moved', { name, position }),
      dropped: (name, position) => t('rankedList.dropped', { name, position }),
      canceled: (name) => t('rankedList.canceled', { name })
    }),
    [t]
  )
}
