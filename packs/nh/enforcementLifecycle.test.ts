import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import {
  CASE_EDGES_TODAY,
  CASE_LABELS_TODAY,
  caseEdgesOf,
  edgesWithoutOrders,
  enforcementLifecycleOf,
  labelsOf,
  labelsWithoutOrders,
  manifestIssues,
} from '@/test/caseLifecycleEdges'

describe('the nh enforcement case lifecycle', () => {
  it("declares today's case edges", () =>
    expect(caseEdgesOf(enforcementLifecycleOf(NH_PACK))).toEqual(CASE_EDGES_TODAY))

  it("keeps today's status labels", () =>
    expect(labelsOf(enforcementLifecycleOf(NH_PACK))).toEqual(CASE_LABELS_TODAY))

  it('keeps the manifest valid', () => expect(manifestIssues(NH_PACK.manifest)).toEqual([]))
})
