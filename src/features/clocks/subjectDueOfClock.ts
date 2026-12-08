import type { ClockRow } from '@/features/clocks/adjustClock'
import { requireDue } from '@/features/clocks/clockDue'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export function subjectDueOfClock(clock: ClockRow, rule: ClockRule): SubjectDue {
  return {
    ruleKey: clock.ruleKey,
    ruleVersion: clock.ruleVersion,
    packVersion: clock.packVersion,
    startEvent: clock.startEvent,
    startDate: clock.startDate as CivilDate,
    countingMethod: clock.countingMethod,
    due: requireDue(clock),
    rolledFrom: clock.rolledFrom as CivilDate | null,
    consequence: rule.consequence.text,
  }
}
