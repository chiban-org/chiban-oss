import { describe, expect, it } from 'vitest'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { evaluateCondition, factContextOf } from '@/features/lifecycle/facts/evaluate'
import type { FactCondition } from '@/features/packs/schema'
import { charteredWhen, XX_CHARTER } from '@/test/packs/xx/vocabulary/caseFactsTownFact'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'
import { townFactAnswers } from './townFact'

const DECLARED = [
  {
    key: XX_CHARTER,
    label: 'Charter',
    choices: [
      { key: 'home_rule', label: 'Home rule' },
      { key: 'general_law', label: 'General law' },
    ],
  },
]

const BASE = factContextOf({ classification: 'residential', dwellingUnits: 1, afterTheFact: false })

function contextWith(values: Record<string, string | null>): CaseFactContext {
  return { ...BASE, vocabulary: townFactAnswers(DECLARED, values) }
}

const homeRule: FactCondition = { fact: 'townFact', key: XX_CHARTER, in: ['home_rule'] }
const generalLaw: FactCondition = { fact: 'townFact', key: XX_CHARTER, in: ['general_law'] }

describe('a categorical town fact in a condition', () => {
  it('holds for the value the town published', () => {
    const ctx = contextWith({ [XX_CHARTER]: 'home_rule' })
    expect(evaluateCondition(ctx, homeRule)).toBe(true)
    expect(evaluateCondition(ctx, generalLaw)).toBe(false)
  })

  it('matches nothing while the town has not set it', () => {
    const ctx = contextWith({ [XX_CHARTER]: null })
    expect(evaluateCondition(ctx, homeRule)).toBe(false)
    expect(evaluateCondition(ctx, generalLaw)).toBe(false)
  })

  it('is a manifest issue when it names a value the fact does not declare', () => {
    const manifest = charteredWhen({ fact: 'townFact', key: XX_CHARTER, in: ['charter_town'] })
    expect(issuesOf(manifest.manifest)).toEqual([
      'A condition names value charter_town of town fact xx.charter, which the fact does not declare.',
    ])
  })

  it('is a manifest issue when it names a town fact with no declared values', () => {
    const manifest = charteredWhen({ fact: 'townFact', key: 'xx.households', in: ['many'] })
    expect(issuesOf(manifest.manifest)).toEqual([
      'A condition names town fact xx.households, which the pack does not declare with values.',
    ])
  })

  it('adds no issue when the fact and value are declared', () => {
    const manifest = charteredWhen(homeRule)
    expect(issuesOf(manifest.manifest)).toEqual([])
  })
})
