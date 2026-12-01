import { describe, expect, it } from 'vitest'
import { withPackForTest } from '@/features/packs/registry'
import { uncoveredRules } from '@/test/packSuite/coverage'
import { dueTargets } from '@/test/packSuite/dueTargets'
import { scenarioIssues } from '@/test/packSuite/fixtureChecks'
import { SUITE_PACKS, suiteCases } from '@/test/packSuite/suitePacks'

describe('the shared pack suite fixtures', () => {
  it('runs nh and me from the registry and xx directly', () => {
    expect(SUITE_PACKS.map((s) => [s.id, s.pack.manifest.id, s.scenarios.packId])).toEqual([
      ['nh', 'nh', 'nh'],
      ['me', 'me', 'me'],
      ['xx', 'xx', 'xx'],
    ])
  })

  describe.each(suiteCases())('%s', (_id, suite) => {
    it('names only classifications, starters, types and rules its pack has', () => {
      expect(withPackForTest(suite.pack, () => scenarioIssues(suite))).toEqual([])
    })

    it('routes every clock rule with a stated consequence to a scenario that pins it', () => {
      expect(withPackForTest(suite.pack, () => uncoveredRules(suite))).toEqual([])
    })
  })

  it('reports a type key that no fixture type or world type defines', () => {
    const [nh] = SUITE_PACKS
    if (nh === undefined) throw new Error('no nh suite pack')
    const broken = {
      ...nh,
      scenarios: { ...nh.scenarios, permit: { ...nh.scenarios.permit, typeKey: 'NOPE' } },
    }
    expect(scenarioIssues(broken)).toContain('permit.typeKey NOPE is not a fixture type')
  })

  it('probes NH periods that end on the observed Independence Day', () => {
    const nh = SUITE_PACKS[0]
    if (nh === undefined) throw new Error('no nh')
    expect(dueTargets(nh.pack, 2027)).toContain('2027-07-05')
    expect(dueTargets(nh.pack, 2027)).not.toContain('2027-07-04')
  })
})
