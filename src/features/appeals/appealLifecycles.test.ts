import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { appealRouteIssues } from '@/features/packs/schema/appealRoutes'
import { XX_APPEAL_CASES } from '@/test/packs/xx/appealLifecycles'

describe('the xx appeal case pack', () => {
  it('parses as a pack manifest', () => {
    const parsed = PackManifestSchema.safeParse(XX_APPEAL_CASES.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })

  it('declares routes the route checks accept', () =>
    expect(appealRouteIssues(XX_APPEAL_CASES.appealRoutes, XX_APPEAL_CASES.manifest)).toEqual([]))
})
