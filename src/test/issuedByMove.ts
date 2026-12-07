import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications } from '@/db/schema'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { type MadeApplication, makeApplication, type PermitWorld } from '@/test/applicationFixtures'
import { addDays, type CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export interface IssuedByMove {
  issuedOn: string
  now: Date
  typeKey?: string
}

export async function recordIssueMove(
  db: Db,
  world: Pick<PermitWorld, 'admin'>,
  applicationId: string,
  issue: { issuedOn: string; now: Date },
): Promise<void> {
  const [row] = await db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const moved = await db.transaction((tx) =>
    moveApplication(
      tx,
      world.admin,
      {
        applicationId,
        purpose: 'issue',
        expectedRowVersion: row?.rowVersion ?? 0,
        effectiveOn: issue.issuedOn as CivilDate,
        cutover: true,
      },
      signal,
      issue.now,
    ),
  )
  if (!moved.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `issue move failed: ${JSON.stringify(moved.error)}`)
  }
}

export async function issuedByMove(
  db: Db,
  world: PermitWorld,
  issue: IssuedByMove,
): Promise<MadeApplication> {
  const decidedOn = addDays(issue.issuedOn as CivilDate, -1)
  const made = await makeApplication(
    db,
    world,
    { state: 'decided', receivedDate: addDays(decidedOn, -1), decidedOn },
    issue.now,
    issue.typeKey,
  )
  await recordIssueMove(db, world, made.applicationId, issue)
  return made
}
