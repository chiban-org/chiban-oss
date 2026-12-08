import type { EffectDef } from '@/features/lifecycle/effects/types'
import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/refunds/keys'
import { insertPayable } from '@/features/money/payables'
import type { Accrual, PayableKind } from '@/features/packs/schema/vocabulary/refunds'
import { dollarsToCents } from '@/lib/money'
import { err, ok } from '@/types/result'

export function owedCents(
  params: { cents?: number; centsField?: string },
  payload: Readonly<Record<string, unknown>>,
): number | null {
  if (params.cents !== undefined) return params.cents
  const raw = params.centsField === undefined ? undefined : payload[params.centsField]
  if (typeof raw === 'number') return Number.isInteger(raw * 100) ? raw * 100 : null
  return typeof raw === 'string' ? dollarsToCents(raw) : null
}

export const TOWN_OWES: EffectDef = {
  paramsSchema: EFFECT_PARAMS.town_owes,
  async apply(tx, ctx, params) {
    const spec = params as unknown as {
      kind: PayableKind
      cents?: number
      centsField?: string
      accrual?: Accrual
    }
    const cents = owedCents(spec, ctx.payload)
    if (cents === null || cents <= 0) return err('owed_amount_invalid')
    await insertPayable(tx, {
      case: ctx.case,
      kind: spec.kind,
      sourceKey: 'town_owes',
      principalCents: cents,
      ledgerRefundableCents: 0,
      ...(spec.accrual === undefined
        ? {}
        : { accrual: { value: spec.accrual, from: ctx.effectiveOn } }),
      byTransitionId: ctx.transitionId,
    })
    return ok(undefined)
  },
}
