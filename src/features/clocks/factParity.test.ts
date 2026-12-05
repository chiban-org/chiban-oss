import { describe, expect, it } from 'vitest'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { factContextOf } from '@/features/lifecycle/facts/evaluate'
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

const manifests = new Map<string, PackManifest>()

function manifestOf(id: string): PackManifest {
  const held = manifests.get(id)
  if (held !== undefined) return held
  const parsed = PackManifestSchema.parse((id === 'xx' ? XX_PACK : packById(id)).manifest)
  manifests.set(id, parsed)
  return parsed
}

function clockRulesOf(id: string): ClockRule[] {
  return manifestOf(id).rules.filter((r): r is ClockRule => r.kind === 'clock')
}

type OptionValues = Record<string, string | boolean | null>

function optionChoices(option: PackManifest['localOptions']['options'][number]) {
  return option.kind === 'on_off' ? [true, false] : [...option.choices.map((c) => c.key), null]
}

function defaultOptions(manifest: PackManifest): OptionValues {
  return Object.fromEntries(manifest.localOptions.options.map((o) => [o.key, o.default]))
}

function singleOptionVariants(manifest: PackManifest): OptionValues[] {
  const defaults = defaultOptions(manifest)
  return manifest.localOptions.options.flatMap((option) =>
    optionChoices(option).map((choice) => ({ ...defaults, [option.key]: choice })),
  )
}

function optionVariants(manifest: PackManifest): OptionValues[] {
  const variants: OptionValues[] = [{}]
  for (const option of manifest.localOptions.options) {
    const next = variants.flatMap((v) =>
      optionChoices(option).map((choice) => ({ ...v, [option.key]: choice })),
    )
    variants.splice(0, variants.length, ...next.slice(0, 64))
  }
  return [...singleOptionVariants(manifest), ...variants]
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
  const localOptions = defaultOptions(manifest)
  const matrix = combos.map((c) => ({ ...base, localOptions, ...c }))
  return [...matrix, ...optionVariants(manifest).map((localOptions) => ({ ...base, localOptions }))]
}

function expectedHolds(c: FactCondition, facts: ProjectFacts, defaults: OptionValues): boolean {
  if (c.fact === 'classification') return c.in.some((kind) => kind === facts.classification)
  if (c.fact === 'dwellingUnits') return (facts.dwellingUnits ?? 0) > c.gt
  if (c.fact === 'determination') return Boolean(facts.determinations?.[c.key]) === c.is
  if (c.fact === 'decisionFiledLate') return facts.decisionFiledLate === true
  if (c.fact === 'outcome') return c.in.some((outcome) => outcome === facts.outcome)
  if (c.fact === 'significantDecision') return Boolean(facts.significantDecision) === c.is
  if (c.fact === 'restrictionImposed') return Boolean(facts.restrictionImposed) === c.is
  if (c.fact === 'finalReviewBoard') return c.in.some((board) => board === facts.finalReviewBoard)
  if (c.fact === 'localOption') {
    const chosen = facts.localOptions ?? defaults
    const value = c.option in chosen ? chosen[c.option] : null
    return c.is === undefined ? c.in?.some((key) => key === value) === true : value === c.is
  }
  return false
}

function legacyHolds(
  when: readonly FactCondition[],
  facts: ProjectFacts,
  manifest: PackManifest,
): boolean {
  const defaults = defaultOptions(manifest)
  return when.every((c) => expectedHolds(c, facts, defaults))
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
        expect(selected, rule.key).toBe(legacyHolds(conditions, facts, manifestOf(id)))
        if (cases.length === 0) continue
        const legacy = cases.find((c) =>
          legacyHolds(onlyWhenConditions(c.when), facts, manifestOf(id)),
        )
        const otherwise = 'cases' in rule.length ? rule.length.otherwise : 0
        expect(resolveRuleLength(rule, facts, null, undefined).value, rule.key).toBe(
          legacy?.value ?? otherwise,
        )
      }
    }
  })

  it.each(PACK_IDS)('covers every declared option value for %s', (id) => {
    const variants = optionVariants(manifestOf(id))
    for (const option of manifestOf(id).localOptions.options) {
      for (const choice of optionChoices(option)) {
        expect(
          variants.some((v) => v[option.key] === choice),
          `${option.key}=${String(choice)}`,
        ).toBe(true)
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
        expect(cancelled, rule.key).toBe(
          legacyHolds(onlyWhenConditions(by.onlyWhen), facts, manifestOf(id)),
        )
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
