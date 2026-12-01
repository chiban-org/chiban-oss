import { describe, expect, it } from 'vitest'
import { factMatches, resolveRuleLength } from '@/features/clocks/ruleEngine'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { ruleByKey } from '@/features/packs/loadPack'
import { packById } from '@/features/packs/registry'
import { type ClockRule, FactConditionSchema, PackManifestSchema } from '@/features/packs/schema'

const rule = () => ruleByKey(packById('nh').manifest, 'nh.pb.decision') as ClockRule
const facts = (determinations?: Record<string, boolean>): ProjectFacts => ({
  classification: null,
  dwellingUnits: null,
  afterTheFact: false,
  ...(determinations === undefined ? {} : { determinations }),
})

describe('determination fact', () => {
  it.each([
    [{ 'nh.regional_impact': true }, 95],
    [{ 'nh.regional_impact': false }, 65],
    [undefined, 65],
  ])('gives the planning board decision clock %j %i days', (determinations, days) => {
    expect(resolveRuleLength(rule(), facts(determinations), null, undefined).value).toBe(days)
  })

  it('treats an absent key as false', () => {
    const when = { fact: 'determination' as const, key: 'xx.thing', is: false }
    expect(factMatches(when, facts())).toBe(true)
    expect(factMatches({ ...when, is: true }, facts({ 'xx.thing': true }))).toBe(true)
    expect(factMatches({ ...when, is: true }, facts())).toBe(false)
  })

  it('needs a key', () => {
    expect(
      FactConditionSchema.safeParse({ fact: 'determination', key: '', is: true }).success,
    ).toBe(false)
  })

  it('refuses a clock that names a determination the pack does not declare', () => {
    const data = packById('nh').manifest
    const rules = data.rules.map((r) =>
      r.key === 'nh.pb.decision' && r.kind === 'clock'
        ? {
            ...r,
            length: {
              unit: 'days' as const,
              cases: [
                { when: { fact: 'determination' as const, key: 'nh.nope', is: true }, value: 95 },
              ],
              otherwise: 65,
            },
          }
        : r,
    )
    expect(
      PackManifestSchema.safeParse({ ...data, rules }).error?.issues.map((i) => i.message),
    ).toContain('clock nh.pb.decision names determination nh.nope, which the pack does not declare')
  })
})
