import { afterEach, describe, expect, it } from 'vitest'
import { completenessStepFor } from '@/features/applications/completenessStep'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ClockRule, PackRule, ProceedingClassification } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_SR_CITATION } from '@/test/packs/xx/lifecycleRules'
import { xxPackWith } from '@/test/packs/xx/variants'

afterEach(() => setActivePackForTest(null))

const REVIEW_KEY = 'xx.trade.completeness_review'
const CLASSIFICATION_KEY = 'xx.trade_review'

const REVIEW: ClockRule = {
  kind: 'clock',
  key: REVIEW_KEY,
  version: 1,
  label: 'Review the trade application for completeness',
  citation: XX_SR_CITATION,
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'application_received',
  length: { unit: 'days', value: 10 },
  direction: 'after',
  satisfiedBy: ['application_completed'],
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

function packWithReview() {
  const trade = XX_PACK.manifest.classifications.find((c) => c.key === 'xx.trade_permit')
  const classification = {
    ...trade,
    key: CLASSIFICATION_KEY,
    label: 'Trade permit with a completeness review',
    mandatoryRuleKeys: [REVIEW_KEY],
  } as ProceedingClassification
  const rules: PackRule[] = [...XX_PACK.manifest.rules, REVIEW]
  return xxPackWith({
    manifest: {
      ...XX_PACK.manifest,
      rules,
      classifications: [...XX_PACK.manifest.classifications, classification],
    },
    pack: { ruleAreas: [{ title: 'All rules', rules }] },
  })
}

describe('the completeness step for a clock met by the completeness event', () => {
  it('is offered when the clock declares the event it is met by', () => {
    setActivePackForTest(packWithReview())
    expect(completenessStepFor(CLASSIFICATION_KEY)).toBe('meets_completeness_clock')
  })
})
