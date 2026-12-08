import type { DbOrTx, Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { ISSUE_CERTIFICATE } from '@/features/lifecycle/effects/actors/issueCertificate'
import { RELEASE_GUARANTEE } from '@/features/lifecycle/effects/actors/releaseGuarantee'
import type { EffectDef } from '@/features/lifecycle/effects/types'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import type { StepTypeDef } from '@/features/lifecycle/steps/types'
import { PERFORMANCE_GUARANTEE } from '@/features/lifecycle/steps/vocabulary/guarantee'
import { NOTICE_COPY } from '@/features/lifecycle/steps/vocabulary/noticeParams'
import { OFFER, OFFER_RESPONSE } from '@/features/lifecycle/steps/vocabulary/offer'
import { REFERRAL, REFERRAL_REPLY } from '@/features/lifecycle/steps/vocabulary/referral'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type {
  ClockChange,
  ProblemCopy,
  VocabularyAnswers,
  VocabularyMove,
  VocabularyProblem,
  VocabularySweep,
} from '../types'
import { CERTIFICATE_COPY, type CertificateError, certificateProblems } from './certificates'
import { EMIT_IF_COVERED } from './coverEffect'
import { GUARANTEE_COPY, type GuaranteeError, guaranteeProblems } from './guarantees'
import { ITEMISED_COPY, itemisedProblems } from './itemisedProblems'
import type { EffectKey, StepKey } from './keys'
import { noticeProblems } from './noticeProblems'

export const STEPS: { [K in StepKey]: StepTypeDef } = {
  offer: OFFER,
  offer_response: OFFER_RESPONSE,
  referral: REFERRAL,
  referral_reply: REFERRAL_REPLY,
  performance_guarantee: PERFORMANCE_GUARANTEE,
}
export const EFFECTS: { [K in EffectKey]: EffectDef } = {
  emit_if_covered: EMIT_IF_COVERED,
  release_guarantee: RELEASE_GUARANTEE,
  issue_certificate: ISSUE_CERTIFICATE,
}
export type EffectErrors = GuaranteeError | CertificateError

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
  const effects = move.transition.effects ?? []
  const unmet = [
    ...(await guaranteeProblems(tx, move.case, effects)),
    ...(await certificateProblems(tx, move.case, effects)),
  ]
  return [
    ...(await itemisedProblems(tx, move)),
    ...(await noticeProblems(tx, move)),
    ...unmet.map((code) => ({ code, as: 'condition_unmet' as const })),
  ]
}

export const PROBLEM_COPY: ProblemCopy = {
  ...ITEMISED_COPY,
  ...GUARANTEE_COPY,
  ...CERTIFICATE_COPY,
  ...NOTICE_COPY,
}

export function onClockChange(_tx: Tx, _change: ClockChange, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export function onCaseOpened(_tx: Tx, _ref: CaseRef, _signal: AbortSignal): Promise<void> {
  return Promise.resolve()
}

export const SWEEP: VocabularySweep | null = null
