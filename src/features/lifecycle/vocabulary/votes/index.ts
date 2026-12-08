import type { DbOrTx, Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { EffectDef } from '@/features/lifecycle/effects/types'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import type { StepTypeDef } from '@/features/lifecycle/steps/types'
import { PROTEST_PETITION } from '@/features/lifecycle/steps/vocabulary/protestPetition'
import { loadPack } from '@/features/packs/loadPack'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import { seatClassLabel } from '@/features/packs/schema/vocabulary/votes'
import type {
  ClockChange,
  ProblemCopy,
  VocabularyAnswers,
  VocabularyMove,
  VocabularyProblem,
  VocabularySweep,
} from '../types'
import type { EffectKey, StepKey } from './keys'

export const STEPS: { [K in StepKey]: StepTypeDef } = { protest_petition: PROTEST_PETITION }
export const EFFECTS: { [K in EffectKey]: EffectDef } = {}
export type EffectErrors = never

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
  seat_excluded: (seatClass) =>
    `A member in the ${seatClassLabel(loadPack().seatClasses, seatClass)} seat cannot vote on this case.`,
  extraterritorial_member_voted:
    'A member from the extraterritorial area can vote only on land in that area.',
  member_name_shared: (name) =>
    `Two members seated on this board are both named ${name}, so their votes cannot be told apart. Rename one of them on the board members page, then record the vote.`,
  member_not_seated:
    'Every member listed must sit on the deciding board on the date of the vote. Remove the members who do not.',
  member_votes_malformed:
    'Enter one line per member: the membership ID, a bar, then for, against, abstain or recused.',
  threshold_not_met: 'The motion did not get the number of votes this decision needs.',
  unanimity_required: 'This decision needs every member present to vote for it.',
  board_size_not_listed:
    'The vote table in the law does not cover a board of this size, so the votes needed cannot be worked out.',
  votes_carry:
    'The votes carry one of the outcomes, so record that outcome instead of no majority.',
  outcome_blocked: (outcome) =>
    `The law does not allow this vote to record ${outcome.replaceAll('_', ' ')} now.`,
  child_conditions_missing:
    'The vote must adopt every condition of the linked decision. Add the ones that are missing.',
  outcome_directed: (outcome) =>
    `The linked decision directs this vote to record ${outcome.replaceAll('_', ' ')}.`,
  signer_line_malformed:
    'Enter one signer per line: the parcel ID, a bar, then its share in basis points, like "P-12 | 1200".',
  duplicate_signer: (parcel) => `Parcel ${parcel} is listed more than once. List each parcel once.`,
  signer_shares_exceed_whole: "The signers' shares add up to more than the whole.",
  protest_outcome_mismatch:
    "The result does not match the signers' shares. Choose the result their shares give.",
}

export function onClockChange(_tx: Tx, _change: ClockChange, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export function onCaseOpened(_tx: Tx, _ref: CaseRef, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export const SWEEP: VocabularySweep | null = null
