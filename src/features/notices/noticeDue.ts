import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { neededDeterminations, possibleFlags } from '@/features/determinations/flags'
import { optionSnapshotOf } from '@/features/localOptions/snapshot'
import { planRequirement } from '@/features/notices/requirementPlan'
import {
  enabledUnder,
  noticeRequirementRules,
  requirementsFor,
} from '@/features/notices/requirementsFor'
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
  const options = optionSnapshotOf(app)
  const staged = enabledUnder(noticeRequirementRules(classification), options)
  const keys = neededDeterminations(staged, 'before_hearing')
  const cases = (await possibleFlags(db, app.id, keys)).map((flags) => ({
    flags,
    rules: requirementsFor(classification, flags, 'before_hearing', options),
  }))
  const leads = await townLeads(
    db,
    cases.flatMap((c) => c.rules),
    signal,
  )
  const calendar = await loadTownCalendar(db, signal)
  return (hearingDate) =>
    cases
      .flatMap(({ flags, rules }) =>
        rules.map((rule) =>
          planRequirement(rule, {
            hearingDate,
            calendar,
            flags,
            townLeadDays: leads,
            publicChoice: null,
            stage: 'before_hearing',
            options,
          }),
        ),
      )
      .flatMap((plan) => (plan === null ? [] : [plan.dueOn]))
      .reduce<CivilDate | null>(
        (earliest, due) => (earliest === null || compareCivil(due, earliest) < 0 ? due : earliest),
        null,
      )
}
