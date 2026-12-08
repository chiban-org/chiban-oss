import type { DbOrTx, Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { START_CLOCKS_FROM_LIST } from '@/features/lifecycle/effects/clocks/startClocksFromList'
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
import type { EffectKey, StepKey } from './keys'
import { CLOCK_START_COPY, clockStartProblems } from './problems'

export const STEPS: { [K in StepKey]: StepTypeDef } = {}
export const EFFECTS: { [K in EffectKey]: EffectDef } = {
  start_clocks_from_list: START_CLOCKS_FROM_LIST,
}
export type EffectErrors = 'milestones_invalid'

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
  tx: DbOrTx,
  move: VocabularyMove,
  signal: AbortSignal,
): Promise<VocabularyProblem[]> {
  return clockStartProblems(tx, move, signal)
}

export const PROBLEM_COPY: ProblemCopy = CLOCK_START_COPY

export function onClockChange(_tx: Tx, _change: ClockChange, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export function onCaseOpened(_tx: Tx, _ref: CaseRef, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export const SWEEP: VocabularySweep | null = null
