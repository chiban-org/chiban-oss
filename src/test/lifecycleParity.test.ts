import { describe, expect, it } from 'vitest'
import {
  RECORDED_EDGES_WITH_DIRECT_ISSUE,
  RECORDED_EDGES_WITHOUT_DIRECT_ISSUE,
  recordedEdges,
} from '@/test/lifecycleParity'

const touchesSuspended = (edge: readonly [string, string]) => edge.includes('suspended')

describe('recordedEdges', () => {
  it('returns today lists by default', () => {
    expect(recordedEdges(false)).toEqual(RECORDED_EDGES_WITHOUT_DIRECT_ISSUE)
    expect(recordedEdges(true)).toEqual(RECORDED_EDGES_WITH_DIRECT_ISSUE)
  })

  it('returns the same lists when suspension is true', () => {
    expect(recordedEdges(false, { suspension: true })).toEqual(RECORDED_EDGES_WITHOUT_DIRECT_ISSUE)
    expect(recordedEdges(true, { suspension: true })).toEqual(RECORDED_EDGES_WITH_DIRECT_ISSUE)
  })

  it('drops exactly the edges into and out of suspended when suspension is false', () => {
    for (const directIssue of [false, true]) {
      const full = recordedEdges(directIssue)
      const without = recordedEdges(directIssue, { suspension: false })
      expect(without).toEqual(full.filter((edge) => !touchesSuspended(edge)))
      expect(full.filter(touchesSuspended)).toEqual([
        ['issued', 'suspended'],
        ['suspended', 'closed'],
        ['suspended', 'issued'],
      ])
      expect(without).toHaveLength(full.length - 3)
    }
  })
})
