import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_APP_LIFECYCLES } from './appLifecycles'
import { XX_OPERATION_OF_LAW_LIFECYCLES } from './operationOfLawLifecycles'

describe('the xx application lifecycles', () => {
  it('declare a valid manifest', () => {
    const parsed = PackManifestSchema.safeParse(XX_APP_LIFECYCLES.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })
})

describe('the xx operation-of-law lifecycles', () => {
  it('declare a valid manifest', () => {
    const parsed = PackManifestSchema.safeParse(XX_OPERATION_OF_LAW_LIFECYCLES.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })
})
