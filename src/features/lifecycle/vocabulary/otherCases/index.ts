import type { DbOrTx, Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { EffectDef } from '@/features/lifecycle/effects/types'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { type CountFact, withinBounds } from '@/features/lifecycle/facts/vocabulary/count'
import {
  type HistoryFact,
  keptCandidates,
  type SumFact,
  totalOf,
} from '@/features/lifecycle/facts/vocabulary/history'
import type { StepTypeDef } from '@/features/lifecycle/steps/types'
import { loadPack } from '@/features/packs/loadPack'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import { subjectPartiesOf } from '@/features/parties/subjectParties'
import type {
  ClockChange,
  ProblemCopy,
  VocabularyAnswers,
  VocabularyMove,
  VocabularyProblem,
  VocabularySweep,
} from '../types'
import { decodeAnswer, encodeAnswer } from './answers'
import { cachedOtherCaseConditions, type NamedFact } from './conditions'
import type { EffectKey, StepKey } from './keys'
import { type CountData, loadCount } from './loadCount'
import { type HistoryData, loadHistory } from './loadHistory'
import { partyHolds, type RegisteredPartyFact, type SubjectParty } from './partyFact'

export const STEPS: { [K in StepKey]: StepTypeDef } = {}
export const EFFECTS: { [K in EffectKey]: EffectDef } = {}
export type EffectErrors = never

function kept(ctx: CaseFactContext, cond: HistoryFact | SumFact) {
  const loaded = decodeAnswer<HistoryData>(ctx, cond).candidates
  return keptCandidates(loaded, cond.within, ctx.moveOn ?? ctx.today)
}

export function evaluateFact(ctx: CaseFactContext, cond: FactCondition): boolean | undefined {
  if (cond.fact === 'count') return withinBounds(decodeAnswer<CountData>(ctx, cond).n, cond)
  if (cond.fact === 'history') return withinBounds(kept(ctx, cond).length, cond.count)
  if (cond.fact === 'sum') return withinBounds(totalOf(kept(ctx, cond)), cond)
  if (cond.fact === 'registeredParty') {
    const parties = decodeAnswer<SubjectParty[]>(ctx, cond)
    return partyHolds(parties, cond, ctx.moveOn ?? ctx.today)
  }
  return undefined
}

async function loadOne(
  db: DbOrTx,
  ref: CaseRef,
  cond: NamedFact,
  signal: AbortSignal,
): Promise<unknown> {
  if (cond.fact === 'count') return await loadCount(db, ref, cond as CountFact)
  if (cond.fact === 'history' || cond.fact === 'sum') {
    return await loadHistory(db, ref, cond as HistoryFact | SumFact, signal)
  }
  return await subjectPartiesOf(db, ref, (cond as RegisteredPartyFact).role)
}

export async function loadFacts(
  tx: DbOrTx,
  ref: CaseRef,
  _ctx: CaseFactContext,
  signal: AbortSignal,
): Promise<VocabularyAnswers> {
  const conditions = cachedOtherCaseConditions(loadPack())
  const answers: Record<string, boolean> = {}
  for (const cond of conditions) {
    signal.throwIfAborted()
    const data = await loadOne(tx, ref, cond, signal)
    Object.assign(answers, encodeAnswer(cond as FactCondition, data))
  }
  return answers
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
