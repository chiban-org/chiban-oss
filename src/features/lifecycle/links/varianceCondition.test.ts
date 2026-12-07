import { afterEach, describe, expect, it } from 'vitest'
import { RECORDED_AT_REGISTRY } from '@/features/decisions/recordingEvent'
import type { CaseFactContext, CaseFactLink } from '@/features/lifecycle/facts/caseFacts'
import { describeUnmet } from '@/features/lifecycle/facts/describeUnmet'
import { evaluateCondition, factContextOf } from '@/features/lifecycle/facts/evaluate'
import { setActivePackForTest } from '@/features/packs/registry'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import {
  XX_RELIES_ON_VARIANCE,
  XX_VARIANCE_APPROVED,
  XX_VARIANCE_CONDITION,
  XX_VARIANCE_GATE,
} from '@/test/packs/xx/varianceGate'
import { XX_VOID_KEY } from '@/test/packs/xx/variants'
import type { CivilDate } from '@/types/civilDate'

const base = factContextOf({ classification: 'residential', dwellingUnits: 1, afterTheFact: false })
const ctx = (patch: Partial<CaseFactContext>): CaseFactContext => ({ ...base, ...patch })
const condition = XX_VARIANCE_CONDITION as FactCondition

function variance(events: string[], bound: string[] = [XX_VOID_KEY]): CaseFactLink {
  return {
    kind: XX_RELIES_ON_VARIANCE,
    direction: 'outgoing',
    endedOn: null,
    targetTransition: null,
    otherState: 'decided',
    otherCategory: 'decided',
    otherEvents: events,
    shape: 'prerequisite',
    otherNumber: 'VAR-2027-0001',
    otherFacts: ctx({
      bound,
      events: events.map((key, i) => ({ key, seq: i + 1, effectiveOn: '2027-04-15' as CivilDate })),
    }),
  }
}

afterEach(() => setActivePackForTest(null))

describe('the xx variance gate condition', () => {
  it('holds with no relied variance', () => {
    expect(evaluateCondition(ctx({ links: [] }), condition)).toBe(true)
  })

  it('fails while a relied variance is approved and unrecorded, naming it', () => {
    setActivePackForTest(XX_VARIANCE_GATE)
    const relying = ctx({ links: [variance([XX_VARIANCE_APPROVED])] })
    expect(evaluateCondition(relying, condition)).toBe(false)
    expect(describeUnmet(condition, relying)).toBe(
      'Relies on VAR-2027-0001, which is not valid until its certificate is recorded.',
    )
  })

  it('holds once the certificate is recorded', () => {
    const recorded = ctx({ links: [variance([XX_VARIANCE_APPROVED, RECORDED_AT_REGISTRY])] })
    expect(evaluateCondition(recorded, condition)).toBe(true)
  })

  it('holds for a variance not yet approved or needing no recording', () => {
    expect(evaluateCondition(ctx({ links: [variance([])] }), condition)).toBe(true)
    expect(
      evaluateCondition(ctx({ links: [variance([XX_VARIANCE_APPROVED], [])] }), condition),
    ).toBe(true)
  })
})
