import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_SUSPENSION_HOLD_PACK } from '@/test/packs/xx/suspensionHold'

describe('the xx pack with suspension as a hold', () => {
  it('parses', () => {
    const parsed = PackManifestSchema.safeParse(XX_SUSPENSION_HOLD_PACK.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })
})
