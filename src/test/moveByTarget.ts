import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import { applications } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { requireTargetMove } from '@/features/lifecycle/kinds/targetPurpose'
import type { CivilDate } from '@/types/civilDate'

export interface TargetMoveInput {
  applicationId: string
  to: Parameters<typeof requireTargetMove>[0]
  expectedRowVersion: number
  onDate?: CivilDate
  closureReason?: string
  cutover?: true
}

export async function moveByTarget(
  tx: Tx,
  actor: Actor | { kind: 'system'; job: string },
  input: TargetMoveInput,
  signal: AbortSignal,
  now?: Date,
) {
  const { to, onDate, cutover, closureReason, ...rest } = input
  return await moveApplication(
    tx,
    actor,
    {
      ...rest,
      ...requireTargetMove(to, closureReason),
      ...(onDate === undefined ? {} : { effectiveOn: onDate }),
      ...(cutover === true ? { cutover } : {}),
    },
    signal,
    now ?? (onDate === undefined ? undefined : new Date(`${onDate}T15:00:00Z`)),
  )
}

export async function suspendByMove(
  db: Db,
  applicationId: string,
  effectiveOn: CivilDate = '2027-03-12' as CivilDate,
): Promise<void> {
  const [row] = await db.select().from(applications).where(eq(applications.id, applicationId))
  const moved = await db.transaction((tx) =>
    moveApplication(
      tx,
      { kind: 'system', job: 'test.suspend' },
      {
        applicationId,
        purpose: 'suspend',
        coreTarget: 'suspended',
        engine: true,
        expectedRowVersion: row?.rowVersion ?? 0,
        effectiveOn,
      },
      new AbortController().signal,
      new Date(`${effectiveOn}T15:00:00Z`),
    ),
  )
  if (!moved.ok)
    throw new AppError(ErrorIds.DB_INVARIANT, `suspend failed: ${JSON.stringify(moved.error)}`)
}
