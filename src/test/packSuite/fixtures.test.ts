import { describe, expect, it } from 'vitest'
import { withPackForTest } from '@/features/packs/registry'
import { uncoveredRules, windowShown } from '@/test/packSuite/coverage'
import { dueTargets } from '@/test/packSuite/dueTargets'
import { scenarioIssues } from '@/test/packSuite/fixtureChecks'
import { PENDING_SCENARIOS } from '@/test/packSuite/pendingScenarios'
import { packEntry } from '@/test/packSuite/perPack'
import { SUITE_PACKS, suiteCases } from '@/test/packSuite/suitePacks'

describe('the shared pack suite fixtures', () => {
  it('runs nh, me and ky from the registry and xx directly', () => {
    expect(SUITE_PACKS.map((s) => [s.id, s.pack.manifest.id, s.scenarios.packId])).toEqual([
      ['nh', 'nh', 'nh'],
      ['me', 'me', 'me'],
      ['xx', 'xx', 'xx'],
      ['xx-operation-of-law', 'xx', 'xx'],
      ['xx-citation', 'xx', 'xx'],
      ['ky', 'ky', 'ky'],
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

  it('leaves a scenario list empty only where the pack marks it pending', () => {
    for (const suite of SUITE_PACKS) {
      const pending = packEntry(PENDING_SCENARIOS, suite.scenarios.packId) ?? []
      for (const name of ['notices', 'decisions', 'enforcement', 'runOut'] as const)
        expect(suite.scenarios[name].length === 0).toBe(pending.includes(name))
    }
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

  it('reports a run-out local option that the pack does not declare', () => {
    const [nh] = SUITE_PACKS
    if (nh === undefined) throw new Error('no nh suite pack')
    const [first] = nh.scenarios.runOut
    if (first === undefined) throw new Error('no nh run-out case')
    const broken = {
      ...nh,
      scenarios: { ...nh.scenarios, runOut: [{ ...first, localOptions: { nope: true } }] },
    }
    expect(scenarioIssues(broken)).toContain(
      `runOut ${first.label} local option nope is not in the pack`,
    )
  })

  it('probes NH periods that end on the observed Independence Day', () => {
    const nh = SUITE_PACKS[0]
    if (nh === undefined) throw new Error('no nh')
    expect(dueTargets(nh.pack, 2027)).toContain('2027-07-05')
    expect(dueTargets(nh.pack, 2027)).not.toContain('2027-07-04')
  })

  it('counts a window as shown only when one appeal graph row has its label and consequence', () => {
    const nh = SUITE_PACKS[0]
    if (nh === undefined) throw new Error('no nh')
    const rule = nh.pack.manifest.rules.find((r) => r.key === 'nh.appeal.zba_rehearing')
    if (rule?.kind !== 'clock') throw new Error('no rehearing rule')
    const row = `Zoning Board decision | ${rule.label} | ${rule.consequence.text}`
    expect(windowShown(`## Appeal graph\n${row}\n`, nh.pack, rule.key)).toBe(true)
    expect(windowShown(`## Clocks\n${row}\n`, nh.pack, rule.key)).toBe(false)
    expect(
      windowShown(`## Appeal graph\n${rule.label}\n${rule.consequence.text}\n`, nh.pack, rule.key),
    ).toBe(false)
  })
})
