import { and, desc, eq, gt } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { caseTransitions, performanceGuarantees } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { WriteCtx } from '@/features/lifecycle/steps/types'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import type { GUARANTEE_KINDS } from './keys'

export type GuaranteeError = 'no_guarantee_held' | 'release_exceeds_held'

export interface PostedGuarantee {
  kind: (typeof GUARANTEE_KINDS)[number]
  amountCents: number
  postedOn: CivilDate
  expiresOn: CivilDate | null
}

async function latestMoveId(tx: Tx, ctx: WriteCtx): Promise<string> {
  const [row] = await tx
    .select({ id: caseTransitions.id })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, ctx.case.kind),
        eq(caseTransitions.caseId, ctx.case.id),
        eq(caseTransitions.transitionKey, ctx.transition.key),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  if (row === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A posted guarantee needs its move', {
      transition: ctx.transition.key,
    })
  }
  return row.id
}

export async function postGuarantee(tx: Tx, ctx: WriteCtx, posted: PostedGuarantee) {
  await tx.insert(performanceGuarantees).values({
    caseKind: ctx.case.kind,
    caseId: ctx.case.id,
    kind: posted.kind,
    amountCents: posted.amountCents,
    heldCents: posted.amountCents,
    postedOn: posted.postedOn,
    expiresOn: posted.expiresOn,
    postedByTransitionId: await latestMoveId(tx, ctx),
  })
}

async function latestHeld(db: DbOrTx, ref: CaseRef, lock: boolean) {
  const query = db
    .select()
    .from(performanceGuarantees)
    .where(
      and(
        eq(performanceGuarantees.caseKind, ref.kind),
        eq(performanceGuarantees.caseId, ref.id),
        gt(performanceGuarantees.heldCents, 0),
      ),
    )
    .orderBy(desc(performanceGuarantees.postedOn), desc(performanceGuarantees.createdAt))
    .limit(1)
  const [row] = lock ? await query.for('update') : await query
  return row ?? null
}

export async function guaranteeRelease(
  db: DbOrTx,
  ref: CaseRef,
  shareBps: number | undefined,
  lock = false,
): Promise<Result<{ id: string; releasedCents: number; heldCents: number }, GuaranteeError>> {
  const held = await latestHeld(db, ref, lock)
  if (held === null) return err('no_guarantee_held')
  const releasedCents =
    shareBps === undefined ? held.heldCents : Math.round((held.amountCents * shareBps) / 10000)
  if (releasedCents > held.heldCents) return err('release_exceeds_held')
  return ok({ id: held.id, releasedCents, heldCents: held.heldCents })
}

export async function guaranteeProblems(
  db: DbOrTx,
  ref: CaseRef,
  effects: readonly Readonly<Record<string, unknown>>[],
): Promise<GuaranteeError[]> {
  const out: GuaranteeError[] = []
  for (const effect of effects) {
    if (effect.type !== 'release_guarantee') continue
    const release = await guaranteeRelease(db, ref, effect.shareBps as number | undefined)
    if (!release.ok) out.push(release.error)
  }
  return out
}

export const GUARANTEE_COPY = {
  no_guarantee_held: 'No performance guarantee is held on this case.',
  release_exceeds_held: 'That release is more than the performance guarantee still holds.',
} as const
