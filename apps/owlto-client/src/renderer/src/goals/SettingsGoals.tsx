import { GOAL_CHECK_MINUTES, goalCheckMinutesSchema } from '@owlto/sdk/shared/goals'
import { Select } from '@renderer/components/ui/select'
import { useTranslation } from 'react-i18next'
import { SettingRow } from '../app/SettingRow'
import { useAppStore } from '../app/store'

/** How often Owlto looks at active channel goals and wakes the agent for ready tasks. */
export function GoalCheckRow() {
  const { t } = useTranslation()
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  return (
    <SettingRow label={t('goals.checkEvery')} htmlFor="goal-check-minutes">
      <Select
        id="goal-check-minutes"
        value={String(settings.goalCheckMinutes)}
        onChange={(event) =>
          void saveSettings({
            ...settings,
            goalCheckMinutes: goalCheckMinutesSchema.parse(Number(event.target.value))
          })
        }
      >
        {GOAL_CHECK_MINUTES.map((minutes) => (
          <option value={minutes} key={minutes}>
            {t(`goals.every.${minutes}`)}
          </option>
        ))}
      </Select>
    </SettingRow>
  )
}
