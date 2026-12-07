import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_TOWN_CASE_PACK } from '@/test/packs/xx/townCase'

describe('the xx pack with town cases', () => {
  it('parses', () => {
    const parsed = PackManifestSchema.safeParse(XX_TOWN_CASE_PACK.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })
})
