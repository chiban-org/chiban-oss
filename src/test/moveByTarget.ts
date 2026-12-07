import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { activeHolds, releaseHold } from '@/features/lifecycle/holds/caseHolds'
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
  if (holdKind === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The pack names no appeal suspension hold kind')
  }
  await placeAppealHold(db, applicationId, holdKind, effectiveOn)
}

export async function releaseAppealHold(
  db: Db,
  applicationId: string,
  releasedOn: CivilDate,
  actor: Actor,
): Promise<void> {
  const holdKind = loadPack().roles.holds.appealSuspension
  const ref = { kind: 'application', id: applicationId } as const
  const held = (await activeHolds(db, ref)).find((h) => h.holdKind === holdKind)
  if (held === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no appeal hold to release')
  const released = await db.transaction((tx) =>
    releaseHold(
      tx,
      { holdId: held.id, releasedOn, byTransitionId: null },
      actor,
      new AbortController().signal,
    ),
  )
  if (!released.ok) throw new AppError(ErrorIds.DB_INVARIANT, `release failed: ${released.error}`)
}
