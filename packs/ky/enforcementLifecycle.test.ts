import { KY_PACK } from '@packs/ky'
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

describe('the ky enforcement case lifecycle', () => {
  it("declares today's case edges", () =>
    expect(caseEdgesOf(enforcementLifecycleOf(KY_PACK))).toEqual(edgesWithoutOrders()))

  it("keeps today's status labels", () =>
    expect(labelsOf(enforcementLifecycleOf(KY_PACK))).toEqual(labelsWithoutOrders()))

  it('keeps the manifest valid', () => expect(manifestIssues(KY_PACK.manifest)).toEqual([]))
})
