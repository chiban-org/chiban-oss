import type { DbOrTx, Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import {
  DECIDE_PARENT,
  type DecideParentError,
} from '@/features/lifecycle/effects/links/decideParent'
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

export const STEPS: { [K in StepKey]: StepTypeDef } = {}
export const EFFECTS: { [K in EffectKey]: EffectDef } = {
  decide_parent: DECIDE_PARENT,
}
export type EffectErrors = DecideParentError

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

export const PROBLEM_COPY: ProblemCopy = {}

export function onClockChange(_tx: Tx, _change: ClockChange, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export function onCaseOpened(_tx: Tx, _ref: CaseRef, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export const SWEEP: VocabularySweep | null = null
