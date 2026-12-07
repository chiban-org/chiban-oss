import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_CURE_BOTH_HOLDS, XX_CURE_CASE_HOLDS } from './cure'
import { XX_ISSUANCE_HOLD } from './issuanceAppealHold'
import { XX_VT_APPEALS } from './vermontAppeal'

describe('the xx issuance appeal scenarios', () => {
  it.each([
    ['suspension by a hold', XX_ISSUANCE_HOLD],
    ['two appeals holding one permit', XX_VT_APPEALS],
    ['development holds as case holds', XX_CURE_CASE_HOLDS],
    ['appeal and development holds together', XX_CURE_BOTH_HOLDS],
  ])('parses with %s', (_name, pack) => {
    const parsed = PackManifestSchema.safeParse(pack.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })
})
