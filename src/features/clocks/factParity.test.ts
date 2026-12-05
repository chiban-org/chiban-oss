import { describe, expect, it } from 'vitest'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { factContextOf } from '@/features/lifecycle/facts/evaluate'
import { legacyFactMatches } from '@/features/lifecycle/facts/legacyFacts'
import { packById } from '@/features/packs/registry'
import {
  type ClockRule,
  DECISION_OUTCOMES,
  type FactCondition,
  type PackManifest,
  PackManifestSchema,
} from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_RULES } from '@/test/packs/xx/rules'
import type { CivilDate } from '@/types/civilDate'
import {
  hearingDependentRulesForEvent,
  keysCancelledBy,
  onlyWhenConditions,
  resolveRuleLength,
  resolveRuleLengthIn,
  rulesForEvent,
} from './ruleEngine'

const PACK_IDS = ['nh', 'me', 'ky', 'xx'] as const
const d = (s: string) => s as CivilDate
const base: ProjectFacts = { classification: 'residential', dwellingUnits: 3, afterTheFact: false }

function manifestOf(id: string): PackManifest {
  return PackManifestSchema.parse((id === 'xx' ? XX_PACK : packById(id)).manifest)
}

function clockRulesOf(id: string): ClockRule[] {
  return manifestOf(id).rules.filter((r): r is ClockRule => r.kind === 'clock')
}

function optionVariants(manifest: PackManifest): Record<string, string | boolean | null>[] {
  const variants: Record<string, string | boolean | null>[] = [{}]
  for (const option of manifest.localOptions.options) {
    const choices =
      option.kind === 'on_off' ? [true, false] : [...option.choices.map((c) => c.key), null]
    const next = variants.flatMap((v) => choices.map((choice) => ({ ...v, [option.key]: choice })))
    variants.splice(0, variants.length, ...next.slice(0, 64))
  }
  return variants
}

function product<T>(axes: readonly (readonly Partial<T>[])[]): Partial<T>[] {
  return axes.reduce<Partial<T>[]>(
    (acc, axis) => acc.flatMap((left) => axis.map((right) => ({ ...left, ...right }))),
    [{}],
  )
}

function factMatrix(id: string): ProjectFacts[] {
  const manifest = manifestOf(id)
  const keys = manifest.determinations.map((x) => x.key)
  const all = (v: boolean) => Object.fromEntries(keys.map((k) => [k, v]))
  const combos = product<ProjectFacts>([
    (['residential', 'nonresidential', null] as const).map((classification) => ({
      classification,
    })),
    [0, 5].map((dwellingUnits) => ({ dwellingUnits })),
    [{}, ...DECISION_OUTCOMES.map((outcome) => ({ outcome }))],
    [{}, ...manifest.boardTypes.map((b) => ({ finalReviewBoard: b.key }))],
    [{}, { determinations: all(true) }, { determinations: all(false) }],
    [true, false].map((v) => ({
      significantDecision: v,
      decisionFiledLate: v,
      restrictionImposed: v,
    })),
  ])
  const matrix = combos.map((c) => ({ ...base, ...c }))
  return [...matrix, ...optionVariants(manifest).map((localOptions) => ({ ...base, localOptions }))]
}

function legacyHolds(when: readonly FactCondition[], facts: ProjectFacts): boolean {
  return when.every((c) => legacyFactMatches(c as never, facts))
}

describe('fact parity', () => {
  it.each(PACK_IDS)('selects and sizes clocks for %s exactly as the legacy chain did', (id) => {
    const matrix = factMatrix(id)
    for (const rule of clockRulesOf(id)) {
      const conditions = onlyWhenConditions(rule.onlyWhen)
      const cases = 'cases' in rule.length ? rule.length.cases : []
      for (const facts of matrix) {
        const select =
          rule.onlyIfHearingScheduled === true ? hearingDependentRulesForEvent : rulesForEvent
        const selected = select([rule], rule.startEvent, new Set([rule.key]), facts).length === 1
        expect(selected, rule.key).toBe(legacyHolds(conditions, facts))
        if (cases.length === 0) continue
        const legacy = cases.find((c) => legacyHolds(onlyWhenConditions(c.when), facts))
        const otherwise = 'cases' in rule.length ? rule.length.otherwise : 0
        expect(resolveRuleLength(rule, facts, null, undefined).value, rule.key).toBe(
          legacy?.value ?? otherwise,
        )
      }
    }
  })

  it.each(PACK_IDS)('cancels clocks for %s exactly as the legacy chain did', (id) => {
    const matrix = factMatrix(id)
    const rules = clockRulesOf(id)
    for (const rule of rules) {
      const by = rule.cancelledBy
      if (typeof by !== 'object') continue
      for (const facts of matrix) {
        const cancelled = keysCancelledBy(rules, by.event, facts).includes(rule.key)
        expect(cancelled, rule.key).toBe(legacyHolds(onlyWhenConditions(by.onlyWhen), facts))
      }
    }
  })

  it('honours atLeast in a rule condition', () => {
    const rule = {
      ...XX_RULES[0],
      onlyWhen: {
        fact: 'atLeast',
        n: 1,
        of: [
          { fact: 'dwellingUnits', gt: 9 },
          { fact: 'classification', in: ['residential'] },
        ],
      },
    } as never as ClockRule
    expect(rulesForEvent([rule], 'application_completed', new Set([rule.key]), base)).toHaveLength(
      1,
    )
    expect(
      rulesForEvent([rule], 'application_completed', new Set([rule.key]), {
        ...base,
        classification: 'nonresidential',
      }),
    ).toHaveLength(0)
  })

  it('sizes a case from a runner fact when given the context', () => {
    const rule = {
      ...XX_RULES[0],
      length: {
        unit: 'days',
        cases: [{ when: { fact: 'event', event: 'xx.review_opened', occurred: true }, value: 45 }],
        otherwise: 30,
      },
    } as never as ClockRule
    const ctx = {
      ...factContextOf(base),
      events: [{ key: 'xx.review_opened', seq: 1, effectiveOn: d('2027-01-15') }],
    }
    expect(resolveRuleLengthIn(rule, ctx, null, undefined).value).toBe(45)
    expect(resolveRuleLength(rule, base, null, undefined).value).toBe(30)
  })

  it('cancels the Maine appeal windows on a granted reconsideration only', () => {
    const me = clockRulesOf('me')
    const granted = { ...base, outcome: 'rehearing_granted' } as const
    expect(keysCancelledBy(me, 'rehearing_vote', granted).sort()).toEqual([
      'me.appeal.boa_court',
      'me.appeal.boa_court_after_planning_board',
    ])
    expect(keysCancelledBy(me, 'rehearing_vote', { ...base, outcome: 'rehearing_denied' })).toEqual(
      [],
    )
    expect(keysCancelledBy(me, 'rehearing_vote', base)).toEqual([])
    expect(keysCancelledBy(me, 'hearing_held', base)).toEqual(['me.pb.decision_no_hearing'])
  })
})
