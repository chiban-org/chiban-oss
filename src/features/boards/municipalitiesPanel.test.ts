import { ME_PACK } from '@packs/me'
import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import { needsStandaloneMunicipalities } from '@/features/boards/municipalitiesPanel'
import { setActivePackForTest } from '@/features/packs/registry'

describe('the standalone municipalities panel in the shipped packs', () => {
  it.each([
    ['nh', NH_PACK],
    ['me', ME_PACK],
  ])('is shown on no %s classification', (_id, pack) => {
    setActivePackForTest(pack)
    try {
      expect(pack.manifest.classifications.filter(needsStandaloneMunicipalities)).toEqual([])
    } finally {
      setActivePackForTest(null)
    }
  })
})
