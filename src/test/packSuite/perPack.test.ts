import { describe, expect, it } from 'vitest'
import {
  NOT_APPLICABLE,
  packEntry,
  perPack,
  requiredPackEntry,
  suiteCasesWith,
} from '@/test/packSuite/perPack'
import { PER_PACK_MAPS } from '@/test/packSuite/perPackMaps'
import { SUITE_PACKS } from '@/test/packSuite/suitePacks'

const SAMPLE = perPack<string>('SAMPLE', [
  ['nh', 'New Hampshire entry'],
  ['me', NOT_APPLICABLE],
])

describe('per-pack suite maps', () => {
  it('returns the entry a pack declares', () => {
    expect(packEntry(SAMPLE, 'nh')).toBe('New Hampshire entry')
  })

  it('returns null for a pack the map marks not applicable', () => {
    expect(packEntry(SAMPLE, 'me')).toBeNull()
  })

  it('refuses a pack with no entry, naming the map and the pack', () => {
    expect(() => packEntry(SAMPLE, 'ky')).toThrow(
      'SAMPLE has no entry for pack ky. Add one, or NOT_APPLICABLE where the scenario does not apply to the pack.',
    )
  })

  it('refuses a not applicable entry where every pack needs one', () => {
    expect(() => requiredPackEntry(SAMPLE, 'me')).toThrow(
      'SAMPLE marks pack me not applicable, but every pack needs an entry.',
    )
  })

  it('keeps only the suite packs a scenario applies to', () => {
    const onlyNh = perPack<string>('ONLY_NH', [
      ['nh', 'yes'],
      ['me', NOT_APPLICABLE],
      ['xx', NOT_APPLICABLE],
      ['ky', NOT_APPLICABLE],
    ])
    expect(suiteCasesWith(onlyNh).map(([id, , entry]) => [id, entry])).toEqual([['nh', 'yes']])
  })

  it('refuses to select cases when a suite pack has no entry', () => {
    expect(() => suiteCasesWith(SAMPLE)).toThrow('SAMPLE has no entry for pack xx.')
  })

  describe.each(PER_PACK_MAPS.map((map) => [map.name, map] as const))('%s', (_name, map) => {
    it('has an entry, or NOT_APPLICABLE, for every pack in the suite', () => {
      const missing = [...new Set(SUITE_PACKS.map((s) => s.scenarios.packId))].filter(
        (packId) => !map.entries.has(packId),
      )
      expect(missing).toEqual([])
    })
  })
})
