import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import { applications } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { placeHold } from '@/features/lifecycle/holds/holdPlacement'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { requireTargetMove } from '@/features/lifecycle/kinds/targetPurpose'
import { loadPack } from '@/features/packs/loadPack'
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

async function placeAppealHold(
  db: Db,
  applicationId: string,
  holdKind: string,
  effectiveOn: CivilDate,
): Promise<void> {
  const ref = { kind: 'application', id: applicationId } as const
  const placed = await db.transaction((tx) =>
    placeHold(
      tx,
      { case: ref, holdKind, source: ref, placedOn: effectiveOn, byTransitionId: null },
      new AbortController().signal,
    ),
  )
  if (!placed.ok) throw new AppError(ErrorIds.DB_INVARIANT, `hold failed: ${placed.error}`)
}

export async function suspendByMove(
  db: Db,
  applicationId: string,
  effectiveOn: CivilDate = '2027-03-12' as CivilDate,
): Promise<void> {
  const holdKind = loadPack().roles.holds.appealSuspension
  if (holdKind !== null) {
    await placeAppealHold(db, applicationId, holdKind, effectiveOn)
    return
  }
  const [row] = await db.select().from(applications).where(eq(applications.id, applicationId))
  const moved = await db.transaction((tx) =>
    moveApplication(
      tx,
      { kind: 'system', job: 'test.suspend' },
      {
        applicationId,
        purpose: 'suspend',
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
