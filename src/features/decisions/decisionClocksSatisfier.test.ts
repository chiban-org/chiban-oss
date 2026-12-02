import { describe, expect, it } from 'vitest'
import {
  boardDecisionDeadlineKeys,
  decisionDeadlineKeys,
  satisfiedByDecisionKeys,
} from '@/features/decisions/decisionClocks'
import { packById, withPackForTest } from '@/features/packs/registry'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'

describe('which clocks deciding meets', () => {
  it('keeps nh.pb.decision met by deciding', () =>
    withPackForTest(packById('nh'), () =>
      expect(boardDecisionDeadlineKeys()).toContain('nh.pb.decision'),
    ))

  it('keeps me.bp.decision waiting for its notice', () =>
    withPackForTest(packById('me'), () =>
      expect(satisfiedByDecisionKeys()).not.toContain('me.bp.decision'),
    ))

  it('does not meet the review window by deciding', () =>
    withPackForTest(XX_MAP_AMENDMENT, () => {
      expect(decisionDeadlineKeys()).toContain('xx.ma.legislative')
      expect(decisionDeadlineKeys()).not.toContain('xx.ma.review_window')
    }))
})
