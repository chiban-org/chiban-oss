import { describe, expect, it } from 'vitest'
import { restrictionFact } from '@/features/clocks/restrictionFact'
import {
  applicableDeterminationKeys,
  classificationScope,
} from '@/features/determinations/applicable'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema } from '@/features/packs/schema'
import {
  XX_EXEMPTING_DETERMINATION,
  XX_FOLLOW_UPS_RECORDED_EXEMPT,
  XX_REZONING_KEY,
} from '@/test/packs/xx/followUps'

const MANIFEST = XX_FOLLOW_UPS_RECORDED_EXEMPT.manifest

describe('a restriction exempted by a recorded determination', () => {
  it('imposes no restriction when the determination is answered yes', () => {
    expect(
      restrictionFact(MANIFEST, XX_REZONING_KEY, 'approved_with_conditions', {
        [XX_EXEMPTING_DETERMINATION]: true,
      }),
    ).toEqual({ restrictionImposed: false })
  })

  it('imposes it when the determination is answered no or not answered', () => {
    expect(
      restrictionFact(MANIFEST, XX_REZONING_KEY, 'approved_with_conditions', {
        [XX_EXEMPTING_DETERMINATION]: false,
      }),
    ).toEqual({ restrictionImposed: true })
    expect(
      restrictionFact(MANIFEST, XX_REZONING_KEY, 'approved_with_conditions', undefined),
    ).toEqual({
      restrictionImposed: true,
    })
  })

  it('asks the determination on the classification, at no notice stage', () => {
    setActivePackForTest(XX_FOLLOW_UPS_RECORDED_EXEMPT)
    const variance = MANIFEST.classifications.find((c) => c.key === XX_REZONING_KEY)
    if (variance === undefined) throw new Error('no variance')
    expect(applicableDeterminationKeys(classificationScope(variance))).toContain(
      XX_EXEMPTING_DETERMINATION,
    )
    expect(
      applicableDeterminationKeys(classificationScope(variance), 'before_hearing'),
    ).not.toContain(XX_EXEMPTING_DETERMINATION)
    setActivePackForTest(null)
  })

  it('refuses a manifest naming an undeclared determination', () => {
    const parsed = PackManifestSchema.safeParse({
      ...MANIFEST,
      classifications: MANIFEST.classifications.map((c) =>
        c.key === XX_REZONING_KEY ? { ...c, restrictionExemptDetermination: 'xx.nowhere' } : c,
      ),
    })
    expect(parsed.error?.issues.map((i) => i.message)).toContain(
      `classification ${XX_REZONING_KEY} names restriction exemption determination xx.nowhere, which the pack does not declare`,
    )
  })
})
