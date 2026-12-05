import { describe, expect, expectTypeOf, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { XX_PACK } from '@/test/packs/xx'
import { CountingPolicySchema } from './counting'
import {
  type PackCommonJob,
  type PackLabels,
  PackLabelsSchema,
  type PackPortal,
  PackPortalSchema,
  type StatePack,
} from './statePack'

const PACKS: [string, StatePack][] = [
  ['nh', packById('nh')],
  ['me', packById('me')],
  ['ky', packById('ky')],
  ['xx', XX_PACK],
]

describe('counting policy schema', () => {
  it.each(PACKS)('parses the %s counting policy', (_id, pack) => {
    expect(CountingPolicySchema.safeParse(pack.counting).error?.issues ?? []).toEqual([])
  })

  it('refuses an unknown roll forward scope', () => {
    const counting = { ...XX_PACK.counting, rollForward: { scope: 'sometimes', citation: 'x' } }
    expect(CountingPolicySchema.safeParse(counting).success).toBe(false)
  })

  it('names the move when a before-direction move is unknown', () => {
    const counting = { ...XX_PACK.counting, beforeDirection: { move: 'sideways', citation: 'x' } }
    const issues = CountingPolicySchema.safeParse(counting).error?.issues ?? []
    expect(issues.map((i) => i.path.join('.'))).toEqual(['beforeDirection.move'])
  })

  it('refuses a short period that is not a positive whole number of days', () => {
    for (const underDays of [0, 2.5, -1])
      expect(
        CountingPolicySchema.safeParse({
          ...XX_PACK.counting,
          shortPeriod: { underDays, citation: 'x' },
        }).success,
      ).toBe(false)
  })
})

describe('labels schema', () => {
  it.each(PACKS)('parses the %s labels', (_id, pack) => {
    expect(PackLabelsSchema.safeParse(pack.labels).error?.issues ?? []).toEqual([])
  })

  it('refuses a pack with no administrative official', () => {
    const labels = { ...XX_PACK.labels, administrativeOfficials: [] }
    expect(PackLabelsSchema.safeParse(labels).success).toBe(false)
  })

  it('refuses an article other than a or an', () => {
    const labels = {
      ...XX_PACK.labels,
      recordsRequest: { ...XX_PACK.labels.recordsRequest, article: 'the' },
    }
    const issues = PackLabelsSchema.safeParse(labels).error?.issues ?? []
    expect(issues.map((i) => i.path.join('.'))).toEqual(['recordsRequest.article'])
  })

  it('keeps the officials a readonly non-empty list', () => {
    expectTypeOf<PackLabels['administrativeOfficials']>().toEqualTypeOf<
      readonly [string, ...string[]]
    >()
  })
})

describe('portal schema', () => {
  it.each(PACKS)('parses the %s portal settings', (_id, pack) => {
    expect(PackPortalSchema.safeParse(pack.portal).error?.issues ?? []).toEqual([])
  })

  it('refuses a common job with no title', () => {
    const portal = { ...XX_PACK.portal, commonJobs: [{ key: 'BP', description: 'Build' }] }
    const issues = PackPortalSchema.safeParse(portal).error?.issues ?? []
    expect(issues.map((i) => i.path.join('.'))).toEqual(['commonJobs.0.title'])
  })

  it('keeps the portal lists readonly', () => {
    expectTypeOf<PackPortal['commonJobs']>().toEqualTypeOf<readonly PackCommonJob[]>()
    expectTypeOf<PackPortal['officeClassifications']>().toEqualTypeOf<readonly string[]>()
  })
})
