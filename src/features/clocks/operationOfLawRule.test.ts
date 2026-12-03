import { describe, expect, it } from 'vitest'
import {
  type ClockConsequence,
  OPERATION_OF_LAW_RESULTS,
  type PackRule,
} from '@/features/packs/schema'
import { XX_PACK_MANIFEST } from '@/test/packs/xx/manifest'
import { operationOfLawEffects, resultStateOf } from './operationOfLawRule'

const xxDecision = XX_PACK_MANIFEST.rules.find((r) => r.key === 'xx.bp.decision') as PackRule

const MAINE = {
  kind: 'by_operation_of_law',
  text: 'Silence is a refusal.',
  trigger: 'automatic',
  result: 'refused',
  satisfiedBy: 'decision_notice',
  showsOutcomeAndAppeal: true,
} as const

const NH_SHAPE = {
  kind: 'by_operation_of_law',
  text: 'The applicant may ask the selectmen to certify.',
  trigger: 'on_request',
  result: 'approved',
  satisfiedBy: 'decision',
  showsOutcomeAndAppeal: false,
} as const

function withConsequence(consequence: ClockConsequence): PackRule {
  return { ...xxDecision, consequence } as PackRule
}

describe('operationOfLawEffects', () => {
  it('reads nothing from a stated consequence', () => {
    expect(operationOfLawEffects(xxDecision)).toBeNull()
    expect(operationOfLawEffects(undefined)).toBeNull()
  })

  it('reads a Maine-shaped refusal', () => {
    expect(operationOfLawEffects(withConsequence(MAINE))).toEqual({
      trigger: 'automatic',
      result: 'refused',
      firesAutomatically: true,
      offersRequest: false,
      resultState: 'denied',
      metByDecisionNotice: true,
      metByDecision: false,
      metByReviewRequest: false,
      showsOutcomeAndAppeal: true,
    })
  })

  it('reads an NH-shaped request', () => {
    expect(operationOfLawEffects(withConsequence(NH_SHAPE))).toEqual({
      trigger: 'on_request',
      result: 'approved',
      firesAutomatically: false,
      offersRequest: true,
      resultState: 'decided',
      metByDecisionNotice: false,
      metByDecision: true,
      metByReviewRequest: false,
      showsOutcomeAndAppeal: false,
    })
  })

  it('maps each result to the state it leaves the application in', () => {
    expect(OPERATION_OF_LAW_RESULTS.map(resultStateOf)).toEqual(['denied', 'decided', null])
  })
})
