import { ME_PACK } from '@packs/me'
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

describe('the me enforcement case lifecycle', () => {
  it("declares today's case edges", () =>
    expect(caseEdgesOf(enforcementLifecycleOf(ME_PACK))).toEqual(edgesWithoutOrders()))

  it("keeps today's status labels", () =>
    expect(labelsOf(enforcementLifecycleOf(ME_PACK))).toEqual(labelsWithoutOrders()))

  it('keeps the manifest valid', () => expect(manifestIssues(ME_PACK.manifest)).toEqual([]))
})
