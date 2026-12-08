import { describe, expect, it } from 'vitest'
import { switchDefaultsOf } from '@/features/workflow/lifecycleSwitches'
import { byLawEdges, lifecycleEdges, lifecycleOfType, sortEdges } from '@/test/lifecycleParity'
import { ME_PACK } from './index'
import { RECORDED_EDGES_OF } from './lifecycleParity.fixtures'

const EXPECTED_BY_LAW_EDGES: Record<string, [string, string][]> = {
  'me.permit': [],
  'me.plumbing_permit': [],
  'me.building_permit': [
    ['submitted', 'refused_by_law'],
    ['under_review', 'refused_by_law'],
  ],
  'me.planning_board': [],
  'me.subdivision': [],
  'me.board_of_appeals': [],
  'me.project': [],
  'me.board_appeal': [],
  'me.reconsideration': [],
  'me.court_petition': [],
  'me.enforcement': [],
  'me.records_request': [],
  'me.inspection': [],
}

describe('the Maine lifecycles against the core graph', () => {
  it.each(
    ME_PACK.starters.map((s) => [s.id, s] as const),
  )('gives %s the moves the core graph gave it', (_id, starter) => {
    const classification = ME_PACK.manifest.classifications.find(
      (c) => c.key === starter.applicationType.classification,
    )
    const lifecycle =
      classification === undefined ? undefined : lifecycleOfType(ME_PACK, classification)
    expect(lifecycle).toBeDefined()
    if (lifecycle === undefined) return
    const switches = {
      ...switchDefaultsOf(ME_PACK.manifest),
      ...starter.applicationType.workflow.switches,
    }
    expect(sortEdges(lifecycleEdges(lifecycle, switches))).toEqual(
      sortEdges(RECORDED_EDGES_OF[starter.id] ?? []),
    )
  })

  it('adds only the by-law edges this file declares', () =>
    expect(
      Object.fromEntries(
        (ME_PACK.manifest.lifecycles ?? []).map((l) => [l.key, sortEdges(byLawEdges(l))]),
      ),
    ).toEqual(EXPECTED_BY_LAW_EDGES))
})
