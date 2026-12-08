import type { DbOrTx, Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import {
  type InstrumentAmount,
  instrumentAmountCents,
  RECORD_INSTRUMENT,
  type RecordInstrumentError,
} from '@/features/lifecycle/effects/money/recordInstrument'
import {
  centsIn,
  REDUCE_FINE,
  type ReduceFineError,
  reductionProblem,
} from '@/features/lifecycle/effects/money/reduceFine'
import type { EffectDef } from '@/features/lifecycle/effects/types'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import type { StepTypeDef } from '@/features/lifecycle/steps/types'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import { formatCents } from '@/lib/money'
import type {
  ClockChange,
  ProblemCopy,
  VocabularyAnswers,
  VocabularyMove,
  VocabularyProblem,
  VocabularySweep,
} from '../types'
import type { EffectKey, StepKey } from './keys'

export const STEPS: { [K in StepKey]: StepTypeDef } = {}
export const EFFECTS: { [K in EffectKey]: EffectDef } = {
  reduce_fine: REDUCE_FINE,
  record_instrument: RECORD_INSTRUMENT,
}
export type EffectErrors = ReduceFineError | RecordInstrumentError

export function evaluateFact(_ctx: CaseFactContext, _cond: FactCondition): boolean | undefined {
  return undefined
}

export function loadFacts(
  _tx: DbOrTx,
  _ref: CaseRef,
  _ctx: CaseFactContext,
  _signal: AbortSignal,
): Promise<VocabularyAnswers> {
  return Promise.resolve({})
}

type Effect = Readonly<Record<string, unknown>>

async function reduceProblems(tx: DbOrTx, move: VocabularyMove, effect: Effect) {
  const cents = move.payload === null ? 0 : centsIn(move.payload, effect.toField as string)
  const checked = await reductionProblem(tx, move.case, { cents, on: move.effectiveOn })
  if (checked.ok) return []
  const { code, accruedCents } = checked.error
  if (code === 'no_accruing_fine') return [problem(code, 'condition_unmet')]
  if (code === 'fine_amount_invalid') return [problem(code, 'payload_invalid')]
  return [problem(`${code}:${formatCents(accruedCents)}`, 'payload_invalid')]
}

async function instrumentProblems(tx: DbOrTx, move: VocabularyMove, effect: Effect) {
  const amount = effect.amount as InstrumentAmount
  if (amount !== 'fine_due' && move.payload === null) return []
  const cents = await instrumentAmountCents(
    tx,
    { case: move.case, payload: move.payload ?? {}, effectiveOn: move.effectiveOn },
    amount,
  )
  if (cents !== null) return []
  return amount === 'fine_due'
    ? [problem('no_fine_due', 'condition_unmet')]
    : [problem('instrument_amount_invalid', 'payload_invalid')]
}

function problem(code: string, as: VocabularyProblem['as']): VocabularyProblem {
  return { code, as }
}

export async function moveProblems(
  tx: DbOrTx,
  move: VocabularyMove,
  _signal: AbortSignal,
): Promise<VocabularyProblem[]> {
  const out: VocabularyProblem[] = []
  for (const effect of move.transition.effects ?? []) {
    if (effect.type === 'reduce_fine') out.push(...(await reduceProblems(tx, move, effect)))
    if (effect.type === 'record_instrument')
      out.push(...(await instrumentProblems(tx, move, effect)))
  }
  return out
}

export const PROBLEM_COPY: ProblemCopy = {
  no_accruing_fine: 'The case has no fine accruing by the day to reduce.',
  fine_amount_invalid: 'The reduced fine must be an amount in dollars and cents.',
  fine_above_accrued: (accrued) =>
    `The reduced fine is more than the ${accrued} accrued by the date of the vote.`,
  no_fine_due: 'The case has no fine due to record.',
  instrument_amount_invalid: 'The recorded amount must be an amount in dollars and cents.',
}

export function onClockChange(_tx: Tx, _change: ClockChange, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export function onCaseOpened(_tx: Tx, _ref: CaseRef, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export const SWEEP: VocabularySweep | null = null
