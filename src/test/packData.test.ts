import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import { packClassification, packLifecycle, packRule, packStarter } from '@/test/packData'
import { XX_PACK } from '@/test/packs/xx'
import { filesMatching, testFilesMatching } from '@/test/sourceScan'

const DEEP_PACK_IMPORT = new RegExp(
  "from '@packs/(?:nh|me|ky)/(?!(?:holidays|abutters/strategy|abutters/resolver|code|scenarios)(?:'|/))[^']+'",
)

describe('pack data helpers', () => {
  it('finds a starter by its application type', () => {
    const [first] = NH_PACK.starters
    expect(first).toBeDefined()
    expect(packStarter(NH_PACK, first?.applicationType.key ?? '')).toBe(first)
  })

  it('names what is missing', () => {
    expect(() => packStarter(NH_PACK, 'ZZ')).toThrow('no starter ZZ in nh')
  })

  it('finds the highest version of a rule', () => {
    const key = XX_PACK.manifest.rules[0]?.key ?? ''
    const highest = Math.max(
      ...XX_PACK.manifest.rules.filter((r) => r.key === key).map((r) => r.version),
    )
    expect(packRule(XX_PACK, key).version).toBe(highest)
  })

  it('finds a classification and a lifecycle by key', () => {
    const [classification] = NH_PACK.manifest.classifications
    const [lifecycle] = NH_PACK.manifest.lifecycles ?? []
    expect(classification).toBeDefined()
    expect(lifecycle).toBeDefined()
    expect(packClassification(NH_PACK, classification?.key ?? '')).toBe(classification)
    expect(packLifecycle(NH_PACK, lifecycle?.key ?? '').key).toBe(lifecycle?.key)
  })
})

describe('pack data imports outside packs', () => {
  it('leaves no fixture importing a pack data module', async () => {
    expect(await filesMatching(['src', 'scripts', 'e2e'], DEEP_PACK_IMPORT)).toEqual([])
  })

  it('leaves no test importing a pack data module', async () => {
    expect(await testFilesMatching(['src', 'scripts', 'e2e'], DEEP_PACK_IMPORT)).toEqual([
      'src/features/packs/packCoupling.test.ts',
    ])
  })
})
