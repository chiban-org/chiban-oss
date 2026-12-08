import type { DbOrTx, Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { EXTEND_CLOCK } from '@/features/lifecycle/effects/clocks/extendClock'
import { EXTEND_CLOCKS } from '@/features/lifecycle/effects/clocks/extendClocks'
import type { EffectDef } from '@/features/lifecycle/effects/types'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import type { StepTypeDef } from '@/features/lifecycle/steps/types'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type {
  ClockChange,
  ProblemCopy,
  VocabularyAnswers,
  VocabularyMove,
  VocabularyProblem,
  VocabularySweep,
} from '../types'
import { consentMoveProblems } from './consentProblems'
import { extensionMoveProblems } from './extensionProblems'
import type { EffectKey, StepKey } from './keys'

export const STEPS: { [K in StepKey]: StepTypeDef } = {}
export const EFFECTS: { [K in EffectKey]: EffectDef } = {
  extend_clock: EXTEND_CLOCK,
  extend_clocks: EXTEND_CLOCKS,
}
export type EffectErrors =
  | 'no_due_date'
  | 'extension_kind_unknown'
  | 'extension_actor_refused'
  | 'extension_cap_exceeded'
  | 'extension_pool_exhausted'
  | 'extension_fraction_exceeded'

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

export async function moveProblems(
  tx: DbOrTx,
  move: VocabularyMove,
  _signal: AbortSignal,
): Promise<VocabularyProblem[]> {
  const consent = await consentMoveProblems(tx, move)
  return consent.length > 0 ? consent : await extensionMoveProblems(tx, move)
}

export const PROBLEM_COPY: ProblemCopy = {
  no_due_date: 'This clock has no fixed date, so it can only be waived.',
  extension_kind_unknown: 'This clock does not allow that kind of extension.',
  extension_actor_refused: 'The law does not let this decider grant that kind of extension.',
  extension_cap_exceeded:
    'This extension would go past the number of extensions or days the law allows for its kind.',
  extension_pool_exhausted:
    'This extension would use more days than remain in the pool these deadlines share.',
  extension_fraction_exceeded:
    'This extension would pass the share of the named review period the law allows.',
  consent_missing: 'Choose a consent document for every party whose consent the law requires.',
  consent_not_on_case: 'Each consent document must be uploaded to this case.',
}

export function onClockChange(_tx: Tx, _change: ClockChange, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export function onCaseOpened(_tx: Tx, _ref: CaseRef, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export const SWEEP: VocabularySweep | null = null
