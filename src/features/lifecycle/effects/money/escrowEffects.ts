import { and, eq, isNull } from 'drizzle-orm'
import { escrowAccounts } from '@/db/schema'
import type { EffectDef } from '@/features/lifecycle/effects/types'
import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/refunds/keys'
import { closeLockedEscrow } from '@/features/money/escrowCloseOut'
import { err, ok } from '@/types/result'
import { owedCents } from './townOwes'

export const OPEN_ESCROW: EffectDef = {
  paramsSchema: EFFECT_PARAMS.open_escrow,
  async apply(tx, ctx, params) {
    const cents = owedCents({ centsField: params.initialCentsField as string }, ctx.payload)
    if (cents === null || cents <= 0) return err('owed_amount_invalid')
    const inserted = await tx
      .insert(escrowAccounts)
      .values({
        caseKind: ctx.case.kind,
        caseId: ctx.case.id,
        escrowKind: params.kind as string,
        initialCents: cents,
        openedOn: ctx.effectiveOn,
      })
      .onConflictDoNothing()
      .returning({ id: escrowAccounts.id })
    return inserted.length === 0 ? err('escrow_already_open') : ok(undefined)
  },
}

export const CLOSE_ESCROW: EffectDef = {
  paramsSchema: EFFECT_PARAMS.close_escrow,
  async apply(tx, ctx, params) {
    const [account] = await tx
      .select()
      .from(escrowAccounts)
      .where(
        and(
          eq(escrowAccounts.caseKind, ctx.case.kind),
          eq(escrowAccounts.caseId, ctx.case.id),
          eq(escrowAccounts.escrowKind, params.kind as string),
          isNull(escrowAccounts.closedOn),
        ),
      )
      .for('update')
    if (account === undefined) return err('escrow_not_open')
    const closed = await closeLockedEscrow(
      tx,
      account,
      { accountId: account.id, on: ctx.effectiveOn, byTransitionId: ctx.transitionId },
      { actor: ctx.recordedBy, signal: ctx.signal },
    )
    return closed.ok ? ok(undefined) : err('escrow_hold_not_released')
  },
}
