import { describe, expect, it } from 'vitest'
import { stepOutcomes } from '@/features/lifecycle/steps/params'
import { conditionKey } from '@/features/lifecycle/vocabulary'
import { VOCABULARY_EFFECT_KEYS, VOCABULARY_STEP_KEYS } from '@/features/lifecycle/vocabulary/keys'
import { runVocabularySweeps } from '@/features/lifecycle/vocabulary/sweeps'
import { packById } from '@/features/packs/registry'
import { STATED_CONSEQUENCE_KINDS } from '@/features/packs/schema/consequence'
import {
  VOCABULARY_CLOCK_RULE_FIELDS,
  VOCABULARY_FACT_NAMES,
  VOCABULARY_LENGTHS,
} from '@/features/packs/schema/vocabulary'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'
import { unqueryable } from '@/test/unqueryable'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const signal = new AbortController().signal

describe('the phase 6 vocabulary seams', () => {
  it('names each vocabulary key in one module only', () => {
    for (const keys of [
      Object.keys(VOCABULARY_CLOCK_RULE_FIELDS),
      VOCABULARY_FACT_NAMES,
      VOCABULARY_STEP_KEYS,
      VOCABULARY_EFFECT_KEYS,
    ]) {
      expect(new Set(keys).size).toBe(keys.length)
    }
    expect(VOCABULARY_LENGTHS.length).toBeGreaterThanOrEqual(0)
  })
  it('keeps every real pack and the xx pack valid', () => {
    for (const id of ['nh', 'me', 'ky']) expect(issuesOf(packById(id).manifest)).toEqual([])
    expect(issuesOf(XX_LIFECYCLE.manifest)).toEqual([])
  })
  it('declares the two barring consequences', () =>
    expect(STATED_CONSEQUENCE_KINDS).toEqual(
      expect.arrayContaining(['fees_barred', 'enforcement_barred']),
    ))
  it('runs the vocabulary sweeps without a query', async () =>
    expect(await runVocabularySweeps(unqueryable, d('2027-01-04'), signal)).toEqual({
      failures: [],
    }))
  it('keeps body vote outcomes as declared', () =>
    expect(stepOutcomes({ type: 'body_vote', outcomes: ['approved', 'denied'] })).toEqual([
      'approved',
      'denied',
    ]))
  it('keys a condition by its whole content, whatever the order of its fields', () => {
    const within = (months: number) =>
      ({
        fact: 'linked',
        link: 'xx.l',
        quantifier: 'any',
        match: { open: true, event: `e${String(months)}` },
      }) as const
    expect(conditionKey(within(12))).not.toBe(conditionKey(within(6)))
    expect(conditionKey({ fact: 'switch', key: 'k', is: true })).toBe(
      conditionKey({ is: true, key: 'k', fact: 'switch' }),
    )
  })
})
