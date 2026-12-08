import { and, asc, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { clocks } from '@/db/schema'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { NO_FIXED_DATE } from '@/features/clocks/clockDue'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { moveCase } from '@/test/mapAmendmentMoves'
import { atSuiteTime } from '@/test/packSuite/clock'
import type { MapAmendmentPlan } from '@/test/packSuite/mapAmendmentCases'
import {
  commissionMeeting,
  createLegislativeBody,
  must,
  recommendedCase,
} from '@/test/packSuite/mapAmendments'
import type { SuiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const REQUESTED_ON = '2027-04-01' as CivilDate

export interface KyLifecycleClocks {
  persisted: (string | null)[][]
  displayed: string[][]
}

export async function kyLifecycleClocks(
  db: Db,
  world: SuiteWorld,
  plan: MapAmendmentPlan,
): Promise<KyLifecycleClocks> {
  await publishLocalOptions(db, world.admin, {
    map_amendment_regime: 'krs_100_2111',
    map_amendment_post_request_deadline: true,
  })
  await createLegislativeBody(db, world, plan)
  const meetingId = await commissionMeeting(db, world, plan.hearingOn)
  const id = await recommendedCase(db, world, plan, meetingId)
  must(
    'review request',
    await moveCase(
      db,
      world.staff,
      {
        applicationId: id,
        transitionKey: 'request_review',
        effectiveOn: REQUESTED_ON,
        payload: {
          requested_by: 'aggrieved_person',
          requester_name: 'Rowan Hale',
          status: 'certified',
        },
      },
      atSuiteTime(REQUESTED_ON),
    ),
  )
  const rows = await db
    .select()
    .from(clocks)
    .where(and(clocksOfApplication(id)))
    .orderBy(asc(clocks.ruleKey))
  const view = await getStaffApplicationView(db, world.staff, id, atSuiteTime(REQUESTED_ON), signal)
  return {
    persisted: rows.map((c) => [c.ruleKey, c.startDate, c.currentDue, c.status, c.metOn]),
    displayed: (view?.clocks ?? []).map((c) => [
      c.ruleLabel,
      c.startEvent,
      c.startDate,
      c.currentDue?.value ?? NO_FIXED_DATE,
      c.status,
    ]),
  }
}
