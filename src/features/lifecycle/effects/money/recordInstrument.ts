import type { DbOrTx, Tx } from '@/db/client'
import { recordedInstruments } from '@/db/schema'
import { caseFineDueCents } from '@/features/ledger/fineDue'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { latestLifecycle } from '@/features/lifecycle/choose/lifecycleFor'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/fines/keys'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'
import type { EffectContext, EffectDef } from '../types'
import { centsIn } from './reduceFine'

export type RecordInstrumentError = 'instrument_amount_invalid' | 'instrument_not_opened'

export type InstrumentAmount = 'fine_due' | { field: string }

export async function instrumentAmountCents(
  db: DbOrTx,
  move: { case: CaseRef; payload: Readonly<Record<string, unknown>>; effectiveOn: CivilDate },
  amount: InstrumentAmount,
): Promise<number | null> {
  const cents =
    amount === 'fine_due'
      ? move.case.kind === 'enforcement_case'
        ? await caseFineDueCents(db, move.case.id, move.effectiveOn)
        : 0
      : centsIn(move.payload, amount.field)
  return cents === null || cents <= 0 ? null : cents
}

function textIn(payload: Readonly<Record<string, unknown>>, key: string): string | null {
  const value = new Map(Object.entries(payload)).get(key)
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

async function insertInstrument(
  tx: Tx,
  ctx: EffectContext,
  values: { instrumentKind: string; lifecycleKey: string; version: number; amountCents: number },
): Promise<CaseRef> {
  const [row] = await tx
    .insert(recordedInstruments)
    .values({
      instrumentKind: values.instrumentKind,
      recordedOn: ctx.effectiveOn,
      amountCents: values.amountCents,
      book: textIn(ctx.payload, 'book'),
      page: textIn(ctx.payload, 'page'),
      lifecycleKey: values.lifecycleKey,
      lifecycleVersion: values.version,
      state: PRE_FILING_STATE,
      stateCategory: 'intake',
    })
    .returning({ id: recordedInstruments.id })
  return { kind: 'recorded_instrument', id: row?.id ?? '' }
}

export const RECORD_INSTRUMENT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.record_instrument,
  async apply(tx, ctx, params) {
    const pack = loadPack()
    const lifecycle = latestLifecycle(pack, params.lifecycle as string)
    if (lifecycle === null) return err('instrument_not_opened')
    const amountCents = await instrumentAmountCents(tx, ctx, params.amount as InstrumentAmount)
    if (amountCents === null) return err('instrument_amount_invalid')
    const ref = await insertInstrument(tx, ctx, {
      instrumentKind: params.instrumentKind as string,
      lifecycleKey: lifecycle.key,
      version: lifecycle.version,
      amountCents,
    })
    const kind = (pack.linkKinds ?? []).find((k) => k.key === params.link)
    await linkCases(tx, {
      linkKind: params.link as string,
      from: ref,
      to: ctx.case,
      targetTransitionId: kind?.targetsMove === true ? ctx.transitionId : null,
      createdOn: ctx.effectiveOn,
    })
    const { openCase } = await import('@/features/lifecycle/runner/openCase')
    const opened = await openCase(
      tx,
      ctx.recordedBy,
      { case: ref, onDate: ctx.effectiveOn, expectedRowVersion: 1 },
      ctx.signal,
      ctx.recordedAt,
    )
    return opened.ok ? ok(undefined) : err('instrument_not_opened')
  },
}
