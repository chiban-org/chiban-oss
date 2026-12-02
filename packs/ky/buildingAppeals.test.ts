import { describe, expect, it } from 'vitest'
import { appealRightsFor } from '@/features/decisions/appealRights'
import { withPackForTest } from '@/features/packs/registry'
import { KY_PACK } from './index'

const BUILDING_PERMITS = ['ky.bp_commercial', 'ky.bp_single_family']

describe('Kentucky building permit appeals', () => {
  it('sends a building official decision to the local appeals board or, where none, the department', () => {
    withPackForTest(KY_PACK, () => {
      for (const key of BUILDING_PERMITS) {
        const text = appealRightsFor(key)
        expect(text).toContain('local appeals board')
        expect(text).toContain('Department of Housing, Buildings and Construction')
        expect(text).toContain('(KRS 198B.070(3), (5))')
        expect(text).not.toContain('Board of Adjustment')
        expect(text).not.toContain('100.261')
        expect(text).not.toContain('30 days')
      }
    })
  })

  it('states that the local appeals board decision goes only to the department', () => {
    withPackForTest(KY_PACK, () => {
      for (const key of BUILDING_PERMITS) {
        expect(appealRightsFor(key)).toContain('KRS 198B.070(4)')
      }
    })
  })
})
