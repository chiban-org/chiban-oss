import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { neededDeterminations, strictestFlags } from '@/features/determinations/flags'
import { planRequirement } from '@/features/notices/requirementPlan'
import { requirementsFor } from '@/features/notices/requirementsFor'
import { townLeads } from '@/features/notices/townLeads'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export async function earliestNoticeDue(
  db: DbOrTx,
  app: ApplicationContext,
  signal: AbortSignal,
): Promise<(hearingDate: CivilDate) => CivilDate | null> {
  const classification = loadPack().classifications.find(
    (c) => c.key === app.typeBody.classification,
  )
  if (classification === undefined) return () => null
  const staged = classification.noticeRequirementKeys.flatMap((key) => {
    const rule = loadPack().rules.find((r) => r.key === key)
    return rule?.kind === 'notice_requirement' ? [rule] : []
  })
  const flags = await strictestFlags(db, app.id, neededDeterminations(staged, 'before_hearing'))
  const rules = requirementsFor(classification, flags, 'before_hearing')
  const leads = await townLeads(db, rules, signal)
  const calendar = await loadTownCalendar(db, signal)
  return (hearingDate) =>
    rules
      .map((rule) =>
        planRequirement(rule, {
          hearingDate,
          calendar,
          flags,
          townLeadDays: leads,
          publicChoice: null,
          stage: 'before_hearing',
        }),
      )
      .flatMap((plan) => (plan === null ? [] : [plan.dueOn]))
      .reduce<CivilDate | null>(
        (earliest, due) => (earliest === null || compareCivil(due, earliest) < 0 ? due : earliest),
        null,
      )
}
