import { describe, expect, it } from 'vitest'
import { byLawEdges, lifecycleEdges, lifecycleOfType, sortEdges } from '@/test/lifecycleParity'
import { KY_PACK } from './index'
import { RECORDED_EDGES_OF } from './lifecycleParity.fixtures'

const DIRECT_ISSUE = 'ky.direct_issue'

const STARTERS = KY_PACK.starters.filter((s) => s.id in RECORDED_EDGES_OF)

const EXPECTED_BY_LAW_EDGES: Record<string, [string, string][]> = {
  'ky.permit': [],
  'ky.electrical_permit': [],
  'ky.board_of_adjustment': [],
  'ky.plat': [],
  'ky.map_amendment': [
    ['awaiting_legislative_body', 'denied_by_law'],
    ['awaiting_legislative_body', 'final_by_law'],
    ['with_legislative_body', 'denied_by_law'],
    ['with_legislative_body', 'final_by_law'],
  ],
  'ky.board_appeal': [],
  'ky.building_appeal': [],
  'ky.court_petition': [],
  'ky.enforcement': [],
  'ky.citation': [['issued', 'final_order']],
  'ky.records_request': [],
  'ky.inspection': [],
}

describe('Kentucky lifecycles against the core graph', () => {
  it('covers every starter but the map amendment', () =>
    expect(KY_PACK.starters.filter((s) => !(s.id in RECORDED_EDGES_OF)).map((s) => s.id)).toEqual([
      'ky.starter.map_amendment',
    ]))

  it.each(
    STARTERS.map((s) => [s.id, s] as const),
  )('gives %s the moves the core graph gave it', (id, starter) => {
    const classification = KY_PACK.manifest.classifications.find(
      (c) => c.key === starter.applicationType.classification,
    )
    const lifecycle =
      classification === undefined ? undefined : lifecycleOfType(KY_PACK, classification)
    expect(lifecycle).toBeDefined()
    if (lifecycle === undefined) return
    const direct = starter.applicationType.workflow.switches?.[DIRECT_ISSUE] ?? false
    expect(sortEdges(lifecycleEdges(lifecycle, { [DIRECT_ISSUE]: direct }))).toEqual(
      sortEdges(RECORDED_EDGES_OF[id] ?? []),
    )
  })

  it('adds only the by-law edges this file declares', () =>
    expect(
      Object.fromEntries(
        (KY_PACK.manifest.lifecycles ?? []).map((l) => [l.key, sortEdges(byLawEdges(l))]),
      ),
    ).toEqual(EXPECTED_BY_LAW_EDGES))
})
