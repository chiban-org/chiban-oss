import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { enforcementFines } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/fines/keys'
import {
  accruedFines,
  FINE_ACCRUAL_COLUMNS,
  type FineAccrualRow,
} from '@/features/money/fineAccrual'
import { dollarsToCents } from '@/lib/money'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import type { EffectDef } from '../types'

export type ReduceFineError = 'no_accruing_fine' | 'fine_amount_invalid' | 'fine_above_accrued'

export function centsIn(payload: Readonly<Record<string, unknown>>, field: string): number | null {
  const value = new Map(Object.entries(payload)).get(field)
  return typeof value === 'string' ? dollarsToCents(value) : null
}

async function accruingFines(db: DbOrTx, ref: CaseRef, lock: boolean): Promise<FineAccrualRow[]> {
  if (ref.kind !== 'enforcement_case') return []
  const query = db
    .select(FINE_ACCRUAL_COLUMNS)
    .from(enforcementFines)
    .where(
      and(
        eq(enforcementFines.caseId, ref.id),
        isNotNull(enforcementFines.perDayCents),
        isNull(enforcementFines.reducedToCents),
      ),
    )
    .orderBy(enforcementFines.id)
  return lock ? await query.for('update') : await query
}

export async function reductionProblem(
  db: DbOrTx,
  ref: CaseRef,
  reduction: { cents: number | null; on: CivilDate },
  lock = false,
): Promise<Result<FineAccrualRow, { code: ReduceFineError; accruedCents: number }>> {
  const fines = await accruingFines(db, ref, lock)
  const [fine] = fines
  if (fine === undefined || fines.length > 1)
    return err({ code: 'no_accruing_fine', accruedCents: 0 })
  const accruedCents = (await accruedFines(db, [fine], reduction.on)).get(fine.id) ?? 0
  if (reduction.cents === null) return err({ code: 'fine_amount_invalid', accruedCents })
  return reduction.cents > accruedCents
    ? err({ code: 'fine_above_accrued', accruedCents })
    : ok(fine)
}

export const REDUCE_FINE: EffectDef = {
  paramsSchema: EFFECT_PARAMS.reduce_fine,
  async apply(tx: Tx, ctx, params) {
    const cents = centsIn(ctx.payload, params.toField as string)
    const fine = await reductionProblem(tx, ctx.case, { cents, on: ctx.effectiveOn }, true)
    if (!fine.ok) return err(fine.error.code)
    await tx
      .update(enforcementFines)
      .set({
        reducedToCents: cents,
        accruesUntil: ctx.effectiveOn,
        reducedByTransitionId: ctx.transitionId,
      })
      .where(eq(enforcementFines.id, fine.value.id))
    return ok(undefined)
  },
}
