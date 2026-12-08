import { describe, expect, it } from 'vitest'
import { EFFECT_KEYS } from '@/features/lifecycle/effects/params'
import { STEP_TYPE_KEYS } from '@/features/lifecycle/steps/params'
import { PackManifestSchema } from '@/features/packs/schema'
import { appealRouteIssues } from '@/features/packs/schema/appealRoutes'
import { RUNNER_FACTS } from '@/features/packs/schema/factConditions'
import {
  VOCABULARY_CLOCK_RULE_FIELDS,
  VOCABULARY_EVENT_FIELDS,
  VOCABULARY_FACT_NAMES,
  VOCABULARY_HOLD_KIND_FIELDS,
  VOCABULARY_LENGTH_UNITS,
  VOCABULARY_LINK_KIND_FIELDS,
  VOCABULARY_MANIFEST_FIELDS,
  VOCABULARY_STATE_FIELDS,
  VOCABULARY_TRANSITION_FIELDS,
} from '@/features/packs/schema/vocabulary'
import { XX_BUILT_PACKS } from './vocabularyBuilt'
import { XX_VOCABULARY_PACKS } from './vocabularyPacks'
import { XX_ROUTE_FIELDS } from './vocabularyRoutes'
import { STEP_PARAMS_ADDED, vocabularyUse } from './vocabularyUse'

const used = vocabularyUse(XX_VOCABULARY_PACKS)

function unused(all: readonly string[], seen: Set<string>): string[] {
  return all.filter((k) => !seen.has(k))
}

describe('the built vocabulary fixture packs', () => {
  it('pass the manifest schema', () => {
    const issues = XX_BUILT_PACKS.flatMap((p) => {
      const parsed = PackManifestSchema.safeParse(p.manifest)
      return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
    })
    expect(issues).toEqual([])
  })
  it('keeps the route fixture routes valid', () =>
    expect(appealRouteIssues(XX_ROUTE_FIELDS.appealRoutes, XX_ROUTE_FIELDS.manifest)).toEqual([]))
})

describe('every vocabulary item is used by an xx fixture', () => {
  it('lists the xx packs', () => {
    expect(XX_VOCABULARY_PACKS.length).toBeGreaterThan(100)
  })
  it('uses every step type', () => expect(unused(STEP_TYPE_KEYS, used.stepTypes)).toEqual([]))
  it('uses every effect', () => expect(unused(EFFECT_KEYS, used.effects)).toEqual([]))
  it('uses every fact', () =>
    expect(unused([...RUNNER_FACTS, ...VOCABULARY_FACT_NAMES], used.facts)).toEqual([]))
  it('uses every clock vocabulary field and length unit', () => {
    expect(unused(Object.keys(VOCABULARY_CLOCK_RULE_FIELDS), used.clockFields)).toEqual([])
    expect(unused(VOCABULARY_LENGTH_UNITS, used.lengthUnits)).toEqual([])
  })
  it('uses every step param and appeal route field added in phase 6', () =>
    expect(unused(STEP_PARAMS_ADDED, used.stepParams)).toEqual([]))
  it('uses every manifest, transition, state, event, hold kind and link kind field', () => {
    expect(unused(Object.keys(VOCABULARY_MANIFEST_FIELDS), used.manifestFields)).toEqual([])
    expect(unused(Object.keys(VOCABULARY_TRANSITION_FIELDS), used.transitionFields)).toEqual([])
    expect(unused(Object.keys(VOCABULARY_STATE_FIELDS), used.stateFields)).toEqual([])
    expect(unused(Object.keys(VOCABULARY_EVENT_FIELDS), used.eventFields)).toEqual([])
    expect(unused(Object.keys(VOCABULARY_HOLD_KIND_FIELDS), used.holdKindFields)).toEqual([])
    expect(unused(Object.keys(VOCABULARY_LINK_KIND_FIELDS), used.linkKindFields)).toEqual([])
  })
})
