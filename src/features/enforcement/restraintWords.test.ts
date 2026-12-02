import { describe, expect, it } from 'vitest'
import { restraintIssuer, restraintIssuerOptions } from '@/features/enforcement/restraintWords'
import { packById, withPackForTest } from '@/features/packs/registry'

describe('restraint words', () => {
  it('names a restraint by the appeals board of the pack', () => {
    withPackForTest(packById('nh'), () => {
      expect(restraintIssuer('appeals')).toBe('the ZBA')
      expect(restraintIssuerOptions()).toEqual([
        ['appeals', 'The ZBA'],
        ['superior_court', 'The superior court'],
      ])
    })
    withPackForTest(packById('me'), () => {
      expect(restraintIssuer('appeals')).toBe('the BOA')
    })
  })
})
