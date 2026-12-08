import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import { byLawEdges, lifecycleEdges, lifecycleOfType, sortEdges } from '@/test/lifecycleParity'
import { RECORDED_EDGES_OF } from './lifecycleParity.fixtures'

const EXPECTED_BY_LAW_EDGES: Record<string, [string, string][]> = {
  'nh.building_permit': [],
  'nh.permit': [],
  'nh.planning_board': [['under_review', 'decided']],
  'nh.design_review': [],
  'nh.zba': [],
  'nh.board_appeal': [],
  'nh.component_appeal': [],
  'nh.rehearing': [],
  'nh.inspection': [],
  'nh.component_rehearing': [],
  'nh.court_petition': [],
  'nh.enforcement': [],
  'nh.zoning_order': [],
  'nh.building_order': [],
  'nh.order_appeal': [],
  'nh.notice_appeal': [],
  'nh.building_order_appeal': [],
  'nh.building_notice_appeal': [],
  'nh.records_request': [],
}

function classificationOf(key: string | undefined) {
  const found = NH_PACK.manifest.classifications.find((c) => c.key === key)
  if (found === undefined) throw new Error(`no classification ${key}`)
  return found
}

describe('nh lifecycles against the core graph', () => {
  it.each(
    NH_PACK.starters.map((s) => [s.id, s] as const),
  )('gives %s the moves the core graph gave it', (_id, starter) => {
    const lifecycle = lifecycleOfType(
      NH_PACK,
      classificationOf(starter.applicationType.classification),
    )
    expect(lifecycle).toBeDefined()
    const switches = starter.applicationType.workflow.switches ?? {}
    expect(sortEdges(lifecycleEdges(lifecycle as NonNullable<typeof lifecycle>, switches))).toEqual(
      sortEdges(RECORDED_EDGES_OF[starter.id] ?? []),
    )
  })

  it('adds only the by-law edges this file declares', () =>
    expect(
      Object.fromEntries(
        (NH_PACK.manifest.lifecycles ?? []).map((l) => [l.key, sortEdges(byLawEdges(l))]),
      ),
    ).toEqual(EXPECTED_BY_LAW_EDGES))
})
