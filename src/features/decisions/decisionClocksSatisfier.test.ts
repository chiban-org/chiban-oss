import { describe, expect, it } from 'vitest'
import { decisionDeadlineKeys } from '@/features/decisions/decisionClocks'
import { withPackForTest } from '@/features/packs/registry'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'

describe('which clocks deciding meets', () => {
  it('does not meet the review window by deciding', () =>
    withPackForTest(XX_MAP_AMENDMENT, () => {
      expect(decisionDeadlineKeys()).toContain('xx.ma.legislative')
      expect(decisionDeadlineKeys()).not.toContain('xx.ma.review_window')
    }))
})
