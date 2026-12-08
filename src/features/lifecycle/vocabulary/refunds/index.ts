import type { DbOrTx, Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { CLOSE_ESCROW, OPEN_ESCROW } from '@/features/lifecycle/effects/money/escrowEffects'
import { REFUND_FEE } from '@/features/lifecycle/effects/money/refundFee'
import { TOWN_OWES } from '@/features/lifecycle/effects/money/townOwes'
import type { EffectDef } from '@/features/lifecycle/effects/types'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import type { StepTypeDef } from '@/features/lifecycle/steps/types'
import { REFUND_SWEEP, settleMetLate } from '@/features/money/refundTriggers'
import type { FactCondition } from '@/features/packs/schema/factConditions'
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
  refund_fee: REFUND_FEE,
  town_owes: TOWN_OWES,
  open_escrow: OPEN_ESCROW,
  close_escrow: CLOSE_ESCROW,
}
export type EffectErrors =
  | 'owed_amount_invalid'
  | 'escrow_already_open'
  | 'escrow_not_open'
  | 'escrow_hold_not_released'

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

export function moveProblems(
  _tx: DbOrTx,
  _move: VocabularyMove,
  _signal: AbortSignal,
): Promise<VocabularyProblem[]> {
  return Promise.resolve([])
}

export const PROBLEM_COPY: ProblemCopy = {
  owed_amount_invalid: 'Enter the amount the town owes, in dollars and cents.',
  escrow_already_open: 'This case already has an open escrow account of that kind.',
  escrow_not_open: 'This case has no open escrow account of that kind.',
  escrow_hold_not_released:
    'The hold this escrow placed could not be lifted, so the account was not closed.',
}

export async function onClockChange(
  tx: Tx,
  change: ClockChange,
  signal: AbortSignal,
): Promise<void> {
  await settleMetLate(tx, change, signal)
}

export function onCaseOpened(_tx: Tx, _ref: CaseRef, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export const SWEEP: VocabularySweep | null = REFUND_SWEEP
