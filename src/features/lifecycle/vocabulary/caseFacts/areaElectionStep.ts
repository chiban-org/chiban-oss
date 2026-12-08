import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { DbOrTx } from '@/db/client'
import { applications } from '@/db/schema'
import { parcelAreasOn } from '@/features/areas/parcelAreas'
import { parcelOfApplication } from '@/features/areas/pinArea'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { civilDateField, dateField, NO_REFS, textField } from '@/features/lifecycle/steps/fields'
import type { StepTypeDef } from '@/features/lifecycle/steps/types'
import type { CivilDate } from '@/types/civilDate'
import { STEP_PARAMS } from './keys'

export async function electableAreas(db: DbOrTx, ref: CaseRef, on: CivilDate): Promise<string[]> {
  if (ref.kind !== 'application') return []
  const parcelId = await parcelOfApplication(db, ref.id)
  return parcelId === null ? [] : await parcelAreasOn(db, parcelId, on)
}

export const AREA_ELECTION: StepTypeDef = {
  paramsSchema: STEP_PARAMS.area_election,
  payloadSchema: () =>
    z.strictObject({ elected_on: civilDateField, area: z.string().trim().min(1) }),
  outcomes: () => null,
  capability: 'application.manage',
  fields: () => [dateField('elected_on', 'Date of the election'), textField('area', 'Area', true)],
  dateKey: 'elected_on',
  refs: () => NO_REFS,
  async problem(tx, ctx, payload) {
    const areas = await electableAreas(tx, ctx.case, String(payload.elected_on) as CivilDate)
    if (areas.length < 2) return 'area_not_split'
    return areas.includes(String(payload.area)) ? null : 'area_not_on_parcel'
  },
  async afterWrite(tx, ctx, payload) {
    if (ctx.case.kind !== 'application') return
    await tx
      .update(applications)
      .set({ areaKey: String(payload.area) })
      .where(eq(applications.id, ctx.case.id))
  },
}
