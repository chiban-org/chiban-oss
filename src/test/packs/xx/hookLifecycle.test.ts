import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_HOOK_PACK } from './hookLifecycle'

describe('the xx hook lifecycle', () => {
  it('declares a valid hook lifecycle', () => {
    const parsed = PackManifestSchema.safeParse(XX_HOOK_PACK.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })
})
