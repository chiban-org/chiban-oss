import { describe, expect, it } from 'vitest'
import {
  type Lifecycle,
  PackManifestSchema,
  type ProceedingClassification,
} from '@/features/packs/schema'
import { switchDefaultsOf } from '@/features/workflow/lifecycleSwitches'
import { validateWorkflow } from '@/features/workflow/validateWorkflow'
import { coreNamedMismatches, lifecycleOfType } from '@/test/lifecycleParity'
import { ME_PACK } from './index'

const ENFORCEMENT = new Set(ME_PACK.manifest.roles.classifications.enforcement)
const APPLICATION_CLASSIFICATIONS = ME_PACK.manifest.classifications.filter(
  (c) => !ENFORCEMENT.has(c.key),
)

function classificationOf(key: string): ProceedingClassification {
  const found = ME_PACK.manifest.classifications.find((c) => c.key === key)
  if (found === undefined) throw new Error(`no classification ${key}`)
  return found
}

function lifecycleOf(key: string): Lifecycle {
  const found = (ME_PACK.manifest.lifecycles ?? []).find((l) => l.key === key)
  if (found === undefined) throw new Error(`no lifecycle ${key}`)
  return found
}

function citationsOf(key: string) {
  const cited = (move: string) =>
    lifecycleOf(key).transitions.find((t) => t.key === move)?.citation ?? null
  return { decide: cited('decide'), refuse_at_intake: cited('refuse_at_intake') }
}

function movesOf(key: string) {
  return lifecycleOf(key).transitions.map(({ citation: _citation, ...t }) => t)
}

const TOWN_RULE = { label: 'Town rule', url: null }
const SECTION_4215 = {
  label: '30-A MRSA §4215',
  url: 'https://legislature.maine.gov/statutes/30-A/title30-Asec4215.html',
}
const SECTION_4403_5 = {
  label: '30-A MRSA §4403(5)',
  url: 'https://legislature.maine.gov/statutes/30-A/title30-Asec4403.html',
}

const SECTION_4353 = {
  label: '30-A MRSA §4353(1), (4); §2691(3)(E)',
  url: 'https://legislature.maine.gov/statutes/30-A/title30-Asec4353.html',
}

const EXPECTED_LIFECYCLES: Record<string, string> = {
  'me.building_permit': 'me.building_permit',
  'me.shoreland_permit': 'me.permit',
  'me.land_use_permit': 'me.permit',
  'me.demolition_permit': 'me.permit',
  'me.sign_permit': 'me.permit',
  'me.internal_plumbing': 'me.plumbing_permit',
  'me.subsurface_wastewater': 'me.plumbing_permit',
  'me.seasonal_conversion': 'me.plumbing_permit',
  'me.pb_subdivision': 'me.subdivision',
  'me.pb_site_plan': 'me.planning_board',
  'me.boa_variance': 'me.board_of_appeals',
  'me.boa_admin_appeal': 'me.board_of_appeals',
}

describe('the Maine application lifecycles', () => {
  it('validates', () => {
    const parsed = PackManifestSchema.safeParse(ME_PACK.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })

  it('names a lifecycle for every application classification', () =>
    expect(
      APPLICATION_CLASSIFICATIONS.filter(
        (c) => c.lifecycleKey === undefined && c.lifecycleBy === undefined,
      ).map((c) => c.key),
    ).toEqual([]))

  it('pins each classification to the lifecycle of its kind', () =>
    expect(
      Object.fromEntries(APPLICATION_CLASSIFICATIONS.map((c) => [c.key, c.lifecycleKey])),
    ).toEqual(EXPECTED_LIFECYCLES))

  it('keeps the state labels the pins show', () =>
    expect(
      (ME_PACK.manifest.lifecycles ?? []).flatMap((l) => l.states.map((s) => s.label)),
    ).toEqual(
      expect.arrayContaining([
        'Submitted',
        'Under review',
        'Decided',
        'Issued',
        'Closed',
        'Denied',
        'Withdrawn',
        'Expired',
      ]),
    ))

  it('gives every core-named state its core category', () =>
    expect(coreNamedMismatches(ME_PACK)).toEqual([]))

  it('keeps every starter publishable against its lifecycle', () =>
    expect(
      ME_PACK.starters.flatMap((s) =>
        validateWorkflow(
          s.applicationType.workflow,
          classificationOf(s.applicationType.classification ?? ''),
          lifecycleOfType(ME_PACK, classificationOf(s.applicationType.classification ?? '')) ??
            null,
          switchDefaultsOf(ME_PACK.manifest),
        ),
      ),
    ).toEqual([]))

  it.each([
    ['me.plumbing_permit', { decide: SECTION_4215, refuse_at_intake: TOWN_RULE }],
    ['me.permit', { decide: TOWN_RULE, refuse_at_intake: TOWN_RULE }],
    ['me.subdivision', { decide: SECTION_4403_5, refuse_at_intake: TOWN_RULE }],
    ['me.planning_board', { decide: TOWN_RULE, refuse_at_intake: TOWN_RULE }],
    ['me.board_of_appeals', { decide: SECTION_4353, refuse_at_intake: TOWN_RULE }],
  ])('cites what governs each decision on %s', (key, expected) =>
    expect(citationsOf(key)).toEqual(expected))

  it.each([
    ['me.plumbing_permit', 'me.permit'],
    ['me.subdivision', 'me.planning_board'],
  ])('gives %s the same moves and states as %s', (split, rest) => {
    expect(movesOf(split)).toEqual(movesOf(rest))
    expect(lifecycleOf(split).states).toEqual(lifecycleOf(rest).states)
  })
})
