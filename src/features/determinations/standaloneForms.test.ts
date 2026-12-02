import { describe, expect, it } from 'vitest'
import { classificationScope } from '@/features/determinations/applicable'
import { standaloneDeterminationKeys } from '@/features/determinations/standaloneForms'
import { loadPack } from '@/features/packs/loadPack'
import { packById, withPackForTest } from '@/features/packs/registry'
import { XX_BOARDLESS_DETERMINATION } from '@/test/packs/xx/boardlessDetermination'
import { xxWetlandLeadPack } from '@/test/packs/xx/wetlandLead'

function standaloneByClassification(): Record<string, string[]> {
  return Object.fromEntries(
    loadPack().classifications.flatMap((c) => {
      const keys = standaloneDeterminationKeys(classificationScope(c))
      return keys.length === 0 ? [] : [[c.key, keys] as const]
    }),
  )
}

describe('determinations offered outside the board panel', () => {
  it.each(['nh', 'me'])('adds no determinations panel to any %s classification', (id) =>
    withPackForTest(packById(id), () => {
      expect(standaloneByClassification()).toEqual({})
    }))

  it('offers the boardless permit its clock determination', () =>
    withPackForTest(XX_BOARDLESS_DETERMINATION, () => {
      expect(standaloneByClassification()).toEqual({ 'xx.building_permit': ['xx.wetland_buffer'] })
    }))

  it('leaves a board application to its board panel', () =>
    withPackForTest(xxWetlandLeadPack(), () => {
      expect(standaloneByClassification()).toEqual({})
    }))
})
