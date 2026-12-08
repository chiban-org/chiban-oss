import type { DbOrTx, Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { EffectDef } from '@/features/lifecycle/effects/types'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import {
  decisionClassHolds,
  loadDecisionClassAnswers,
} from '@/features/lifecycle/facts/vocabulary/decisionClass'
import {
  loadOwnerConsentAnswers,
  ownerConsentHolds,
} from '@/features/lifecycle/facts/vocabulary/ownerConsent'
import {
  loadParticipatedAnswers,
  participatedHolds,
} from '@/features/lifecycle/facts/vocabulary/participants'
import { loadTownFactAnswers, townFactHolds } from '@/features/lifecycle/facts/vocabulary/townFact'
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
import { AREA_ELECTION } from './areaElectionStep'
import { COMMENT_PERIOD } from './commentPeriodStep'
import type { EffectKey, StepKey } from './keys'
import { OWNER_CONSENT } from './ownerConsentStep'

export const STEPS: { [K in StepKey]: StepTypeDef } = {
  comment_period: COMMENT_PERIOD,
  owner_consent: OWNER_CONSENT,
  area_election: AREA_ELECTION,
}
export const EFFECTS: { [K in EffectKey]: EffectDef } = {}
export type EffectErrors = never

export function evaluateFact(ctx: CaseFactContext, cond: FactCondition): boolean | undefined {
  if (cond.fact === 'townFact') return townFactHolds(ctx, cond)
  if (cond.fact === 'decisionClass') return decisionClassHolds(ctx, cond)
  if (cond.fact === 'participated') return participatedHolds(ctx, cond)
  if (cond.fact === 'ownerConsent') return ownerConsentHolds(ctx, cond)
  return undefined
}

export async function loadFacts(
  tx: DbOrTx,
  ref: CaseRef,
  _ctx: CaseFactContext,
  signal: AbortSignal,
): Promise<VocabularyAnswers> {
  return {
    ...(await loadTownFactAnswers(tx, signal)),
    ...(await loadDecisionClassAnswers(tx, ref)),
    ...(await loadParticipatedAnswers(tx, ref)),
    ...(await loadOwnerConsentAnswers(tx, ref, signal)),
  }
}

export function moveProblems(
  _tx: DbOrTx,
  _move: VocabularyMove,
  _signal: AbortSignal,
): Promise<VocabularyProblem[]> {
  return Promise.resolve([])
}

export const PROBLEM_COPY: ProblemCopy = {
  participant_line_invalid:
    'Enter one participant per line: a name, an optional address and how they took part, each separated by "|".',
  comment_outside_period: 'A comment is dated outside the comment period.',
  comment_period_reversed: 'The comment period closes before it opens.',
  consent_parcel_not_on_case: 'Choose one of the parcels this case covers.',
  area_not_split: 'The parcel lies in one area only, so there is no area to elect.',
  area_not_on_parcel: 'Choose one of the areas the parcel lies in.',
}

export function onClockChange(_tx: Tx, _change: ClockChange, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export function onCaseOpened(_tx: Tx, _ref: CaseRef, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export const SWEEP: VocabularySweep | null = null
