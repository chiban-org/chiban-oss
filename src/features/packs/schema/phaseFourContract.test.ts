import { describe, expect, it } from 'vitest'
import { ruleByKey } from '@/features/packs/loadPack'
import { packById } from '@/features/packs/registry'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'

describe('phase 4 pack contract', () => {
  it('declares the New Hampshire determinations with their stored answers', () => {
    const { determinations } = packById('nh').manifest
    expect(
      determinations.map((d) => [d.key, d.answers.map((a) => [a.key, a.satisfies, a.requires])]),
    ).toEqual([
      [
        'nh.regional_impact',
        [
          ['yes', true, null],
          ['no', false, null],
          ['previously_determined', false, 'reference'],
        ],
      ],
      [
        'nh.des_proximity',
        [
          ['within_500ft', true, null],
          ['not_within', false, 'reason_unless_suggested'],
          ['not_applicable', false, 'reason'],
        ],
      ],
    ])
  })

  it('declares the Maine source water determination with a supplier on the satisfying answer', () => {
    const [water] = packById('me').manifest.determinations
    expect(water?.key).toBe('me.source_water')
    expect(water?.answers.map((a) => [a.key, a.satisfies, a.requires])).toEqual([
      ['within', true, 'supplier'],
      ['not_within', false, null],
    ])
  })

  it('names the regional impact determination through a role and the DES one through the proximity rule', () => {
    const nh = packById('nh').manifest
    expect(nh.roles.determinations.regionalImpact).toBe('nh.regional_impact')
    expect(packById('me').manifest.roles.determinations.regionalImpact).toBeNull()
    const proximity = ruleByKey(nh, 'nh.pb.des_500ft')
    expect(proximity.kind === 'proximity' && proximity.determinationKey).toBe('nh.des_proximity')
  })

  it('declares the board types with today keys, functions and abbreviations', () => {
    const rows = (id: string) =>
      packById(id).manifest.boardTypes.map((b) => [b.key, b.function, b.abbreviation])
    expect(rows('nh').slice(0, 2)).toEqual([
      ['planning_board', 'planning', 'Planning Board'],
      ['zba', 'appeals', 'ZBA'],
    ])
    expect(rows('me')[1]).toEqual(['zba', 'appeals', 'BOA'])
    expect(
      rows('nh')
        .slice(2)
        .every(([, fn]) => fn === 'advisory'),
    ).toBe(true)
    expect(rows('nh')).toHaveLength(9)
  })

  it('gives every board type of every pack an article', () => {
    const articles = ['nh', 'me'].flatMap((id) =>
      packById(id).manifest.boardTypes.map((b) => b.article),
    )
    expect(articles).toHaveLength(18)
    expect(new Set([...articles, ...XX_PACK.manifest.boardTypes.map((b) => b.article)])).toEqual(
      new Set(['a']),
    )
  })

  it('refuses a second board type with a unique function', () => {
    const data = packById('nh').manifest
    const [planning] = data.boardTypes
    const result = PackManifestSchema.safeParse({
      ...data,
      boardTypes: [...data.boardTypes, { ...planning, key: 'second_planning' }],
    })
    expect(result.error?.issues.map((i) => i.message)).toContain(
      'board types planning_board and second_planning share the unique function planning',
    )
  })

  it('refuses a proximity rule naming an undeclared determination', () => {
    const data = packById('nh').manifest
    const rules = data.rules.map((r) =>
      r.kind === 'proximity' ? { ...r, determinationKey: 'nh.nowhere' } : r,
    )
    expect(
      PackManifestSchema.safeParse({ ...data, rules }).error?.issues.map((i) => i.message),
    ).toContain(
      'proximity nh.pb.des_500ft names determination nh.nowhere, which the pack does not declare',
    )
  })

  it('refuses an agency key that is an engine recipient role', () => {
    const data = packById('nh').manifest
    const agencyRecipients = [{ key: 'applicant', label: 'Applicant office', shortLabel: 'Office' }]
    expect(
      PackManifestSchema.safeParse({ ...data, agencyRecipients }).error?.issues.map(
        (i) => i.message,
      ),
    ).toContain('agency recipient applicant reuses an engine recipient role')
  })

  it('gives the fictional pack its own determination, agency and board types', () => {
    expect(XX_PACK.manifest.determinations.map((d) => d.key)).toEqual(['xx.wetland_buffer'])
    expect(XX_PACK.manifest.agencyRecipients.map((a) => [a.key, a.shortLabel])).toEqual([
      ['water_office', 'Water Office'],
    ])
    expect(XX_PACK.manifest.boardTypes.map((b) => [b.key, b.function])).toEqual([
      ['land_board', 'planning'],
      ['review_panel', 'appeals'],
      ['tree_council', 'advisory'],
    ])
  })

  it('refuses a reference requirement on a determination other than regional impact', () => {
    const data = XX_PACK.manifest
    const determinations = data.determinations.map((d) => ({
      ...d,
      answers: d.answers.map((a, i) => (i === 0 ? { ...a, requires: 'reference' as const } : a)),
    }))
    const first = determinations[0]
    expect(
      PackManifestSchema.safeParse({ ...data, determinations }).error?.issues.map((i) => i.message),
    ).toContain(
      `determination ${first?.key} answer ${first?.answers[0]?.key} requires a reference, which only the regional impact workflow records`,
    )
  })

  it('refuses a regional impact rule role when the pack names no regional impact determination', () => {
    const data = packById('nh').manifest
    const roles = { ...data.roles, determinations: { regionalImpact: null } }
    expect(
      PackManifestSchema.safeParse({ ...data, roles }).error?.issues.map((i) => i.message),
    ).toContain('role rules.regionalImpactDetermination needs determinations.regionalImpact')
  })

  it('refuses a regional impact determination when the pack has no regional impact workflow rule', () => {
    const data = packById('nh').manifest
    const roles = {
      ...data.roles,
      rules: { ...data.roles.rules, regionalImpactDetermination: null },
    }
    expect(
      PackManifestSchema.safeParse({ ...data, roles }).error?.issues.map((i) => i.message),
    ).toContain('role determinations.regionalImpact needs rules.regionalImpactDetermination')
  })

  it('refuses determination and answer keys the staff action would reject', () => {
    const data = XX_PACK.manifest
    const long = `a${'b'.repeat(100)}`
    const [first] = data.determinations
    const answers = first?.answers.map((a, i) => (i === 0 ? { ...a, key: long } : a)) ?? []
    const keyed = { ...first, key: `xx.${'b'.repeat(98)}`, answers }
    const issues = PackManifestSchema.safeParse({ ...data, determinations: [keyed] }).error?.issues
    expect(issues?.map((i) => [i.path.join('.'), i.message])).toEqual(
      expect.arrayContaining([
        ['determinations.0.key', 'determination and answer keys are at most 100 characters'],
        [
          'determinations.0.answers.0.key',
          'determination and answer keys are at most 100 characters',
        ],
      ]),
    )
  })
})
