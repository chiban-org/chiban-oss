import { describe, expect, it } from 'vitest'
import { factMatches } from '@/features/clocks/ruleEngine'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { localOptionManifestIssues } from '@/features/packs/localOptionChecks'
import { withPackForTest } from '@/features/packs/registry'
import { type FactCondition, FactConditionSchema } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_OPTION_CLOCK, XX_OPTION_CLOCK_RULE } from '@/test/packs/xx/optionClock'

const NO_FACTS: ProjectFacts = { classification: null, dwellingUnits: null, afterTheFact: false }

function issuesFor(condition: FactCondition): string[] {
  return localOptionManifestIssues({
    ...XX_OPTION_CLOCK.manifest,
    rules: [...XX_PACK.manifest.rules, { ...XX_OPTION_CLOCK_RULE, onlyWhen: condition }],
  })
}

describe('the local option fact', () => {
  it('matches an on_off and a choice option and falls back to pack defaults', () => {
    const on: FactCondition = { fact: 'localOption', option: 'xx.permits_issued', is: true }
    const choice: FactCondition = { fact: 'localOption', option: 'xx.code', in: ['xx.code.b'] }
    expect(factMatches(on, { ...NO_FACTS, localOptions: { 'xx.permits_issued': false } })).toBe(
      false,
    )
    expect(factMatches(choice, { ...NO_FACTS, localOptions: { 'xx.code': 'xx.code.b' } })).toBe(
      true,
    )
    expect(withPackForTest(XX_PACK, () => factMatches(on, NO_FACTS))).toBe(true)
    expect(withPackForTest(XX_PACK, () => factMatches(choice, NO_FACTS))).toBe(false)
    expect(
      withPackForTest(XX_PACK, () =>
        factMatches(on, { ...NO_FACTS, localOptions: { 'xx.code': 'xx.code.b' } }),
      ),
    ).toBe(true)
  })

  it('matches a choice key with is and never matches an unset choice', () => {
    const is: FactCondition = { fact: 'localOption', option: 'xx.code', is: 'xx.code.b' }
    expect(factMatches(is, { ...NO_FACTS, localOptions: { 'xx.code': 'xx.code.b' } })).toBe(true)
    expect(factMatches(is, { ...NO_FACTS, localOptions: { 'xx.code': 'xx.code.a' } })).toBe(false)
    const choice: FactCondition = { fact: 'localOption', option: 'xx.code', in: ['xx.code.b'] }
    expect(factMatches(choice, { ...NO_FACTS, localOptions: { 'xx.code': null } })).toBe(false)
  })

  it('refuses neither is nor in, both, and a type mismatch', () => {
    expect(FactConditionSchema.safeParse({ fact: 'localOption', option: 'o' }).success).toBe(false)
    expect(
      FactConditionSchema.safeParse({ fact: 'localOption', option: 'o', is: true, in: ['a'] })
        .success,
    ).toBe(false)
    expect(issuesFor({ fact: 'localOption', option: 'xx.permits_issued', is: 'yes' })).toEqual([
      'clock xx.opt.clock localOption on xx.permits_issued uses is yes of the wrong type',
    ])
  })

  it('names an unknown option, in on an on_off option and a value that is no choice', () => {
    expect(issuesFor({ fact: 'localOption', option: 'nope', is: true })).toEqual([
      'clock xx.opt.clock localOption names unknown option nope',
    ])
    expect(issuesFor({ fact: 'localOption', option: 'xx.permits_issued', in: ['a'] })).toEqual([
      'clock xx.opt.clock localOption uses in on on_off option xx.permits_issued',
    ])
    expect(issuesFor({ fact: 'localOption', option: 'xx.code', in: ['xx.code.z'] })).toEqual([
      'clock xx.opt.clock localOption value xx.code.z is not a choice of xx.code',
    ])
    expect(issuesFor({ fact: 'localOption', option: 'xx.code', is: true })).toEqual([
      'clock xx.opt.clock localOption on xx.code uses is true of the wrong type',
    ])
  })

  it('accepts the option clock rule', () => {
    expect(localOptionManifestIssues(XX_OPTION_CLOCK.manifest)).toEqual([])
  })
})
