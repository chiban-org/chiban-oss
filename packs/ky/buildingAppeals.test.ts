import { describe, expect, it } from 'vitest'
import { appealRightsFor } from '@/features/decisions/appealRights'
import { withPackForTest } from '@/features/packs/registry'
import { routeFromNode } from '@/features/packs/schema/appealRoutes'
import { KY_APPEAL_ROUTES } from './appealRoutes'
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
      }
    })
  })

  it('also states the zoning appeal of an issued building permit to the Board of Adjustment', () => {
    withPackForTest(KY_PACK, () => {
      for (const key of BUILDING_PERMITS) {
        expect(appealRightsFor(key)).toContain(
          'A person or entity claiming to be injuriously affected or aggrieved by the issuance of this permit under the zoning regulation may appeal it to the Board of Adjustment within 30 days after receiving notice of the issuance (KRS 100.261, 100.271).',
        )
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

  it('keeps building and electrical permits off the Board of Adjustment administrative appeal route', () => {
    const toBoard = KY_APPEAL_ROUTES.filter(
      (r) => routeFromNode(r) === 'administrative_decision' && r.node === 'board_appeal',
    )
    expect(toBoard.map((r) => r.excludedClassifications)).toEqual([
      ['ky.bp_commercial', 'ky.bp_single_family', 'ky.electrical'],
    ])
  })

  it('sends an electrical permit decision through the building code appeal under KRS 198B.070', () => {
    withPackForTest(KY_PACK, () => {
      const text = appealRightsFor('ky.electrical')
      expect(text).toContain('Uniform State Building Code (KRS 227.480(4))')
      expect(text).toContain('building inspection program (KRS 198B.060(11))')
      expect(text).toContain('(KRS 198B.070(3), (5))')
      expect(text).toContain('KRS 198B.070(4)')
      expect(text).not.toContain('Board of Adjustment')
    })
  })
})
