import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { satisfactionOf } from '@/features/determinations/answers'
import {
  proximityDetermination,
  regionalImpactDetermination,
  supplierDetermination,
} from '@/features/determinations/declared'
import { planRequirement, type RequirementFlags } from '@/features/notices/requirementPlan'
import { requirementsFor } from '@/features/notices/requirementsFor'
import { townLeads } from '@/features/notices/townLeads'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'
import type { ProceedingClassification } from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'

const EVERY_FLAG: RequirementFlags = {
  regionalImpact: true,
  desWithin: true,
  sourceWaterArea: true,
}

function asksSourceWater(classification: ProceedingClassification): boolean {
  return requirementsFor(classification, EVERY_FLAG, 'before_hearing').some(
    (rule) => rule.onlyWhen === 'source_water_area',
  )
}

async function strictestFlags(
  db: DbOrTx,
  applicationId: string,
  classification: ProceedingClassification,
): Promise<RequirementFlags> {
  const asked = asksSourceWater(classification)
  const [ri, des, sourceWater] = await Promise.all([
    satisfactionOf(db, applicationId, regionalImpactDetermination()),
    satisfactionOf(db, applicationId, proximityDetermination()?.determination ?? null),
    asked ? satisfactionOf(db, applicationId, supplierDetermination()) : null,
  ])
  const hasRegionalImpact = packRoles().rules.regionalImpactDetermination !== null
  return {
    regionalImpact: hasRegionalImpact && ri !== false,
    desWithin: des !== false,
    sourceWaterArea: asked && sourceWater !== false,
  }
}

export async function earliestNoticeDue(
  db: DbOrTx,
  app: ApplicationContext,
  signal: AbortSignal,
): Promise<(hearingDate: CivilDate) => CivilDate | null> {
  const classification = loadPack().classifications.find(
    (c) => c.key === app.typeBody.classification,
  )
  if (classification === undefined) return () => null
  const flags = await strictestFlags(db, app.id, classification)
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
