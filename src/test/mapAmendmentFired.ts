import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { appealNodes } from '@/db/schema'
import { addAppealNode } from '@/features/appeals/graph'
import type { MapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { transmitOn } from '@/test/mapAmendmentMoves'
import {
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  runDaily,
} from '@/test/mapAmendmentSteps'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export async function firedCase(
  db: Db,
  world: MapAmendmentWorld,
  result: 'approve' | 'disapprove' = 'approve',
): Promise<string> {
  const app = await completedMapAmendment(db, world)
  const { hearingId } = await heldCommissionHearing(db, world, app)
  await recommend(db, world, app, hearingId, { result })
  await runDaily(db, '2027-06-09')
  const sent = await transmitOn(db, world, app, '2027-03-20', 'transmit_late', at('2027-06-13'))
  if (!sent.ok) throw new AppError(ErrorIds.DB_INVARIANT, `transmit_late: ${sent.error}`)
  return app
}

export async function firedNodeId(db: Db, applicationId: string): Promise<string> {
  const [node] = await db
    .select({ id: appealNodes.id })
    .from(appealNodes)
    .where(
      and(
        eq(appealNodes.applicationId, applicationId),
        eq(appealNodes.kind, 'legislative_decision'),
      ),
    )
  return node?.id ?? ''
}

export async function filePetition(
  db: Db,
  world: MapAmendmentWorld,
  parentId: string,
  occurredOn = '2027-06-12',
  now = at('2027-06-13'),
) {
  return await addAppealNode(
    db,
    world.staff,
    { parentId, kind: 'court_petition', occurredOn: occurredOn as CivilDate },
    signal,
    now,
  )
}
