import { describe, expect, it } from 'vitest'
import type { PackManifest } from '@/features/packs/schema'
import { appealRouteIssues } from '@/features/packs/schema/appealRoutes'
import { XX_APPEAL_MANIFEST, XX_BOARD_APPEAL, XX_ROUTE } from '@/test/packs/xx/phaseFourFields'

function routeIssues(routes: unknown[], m: PackManifest = XX_APPEAL_MANIFEST): string[] {
  return appealRouteIssues(routes, m)
}

const ISSUANCE = {
  ...XX_ROUTE,
  key: 'xx.issuance_appeal',
  from: { transitions: ['issue'] },
  node: null,
}

const LODGE_IN_VERSION_TWO: PackManifest = {
  ...XX_APPEAL_MANIFEST,
  lifecycles: [
    ...(XX_APPEAL_MANIFEST.lifecycles ?? []),
    {
      ...XX_BOARD_APPEAL,
      version: 2,
      transitions: XX_BOARD_APPEAL.transitions.map((t) =>
        t.key === 'file' ? { ...t, key: 'lodge' } : t,
      ),
    },
  ],
}

describe('the origin and node of an appeal route', () => {
  it('accepts a node route that writes its node and a move route that writes none', () =>
    expect(routeIssues([XX_ROUTE, ISSUANCE])).toEqual([]))

  it('refuses a from that names both a node and an overdue clock', () =>
    expect(
      routeIssues([
        { ...XX_ROUTE, from: { node: 'administrative_decision', overdueClock: 'xx.nope' } },
      ]),
    ).toContain('appealRoute 0: does not parse'))

  it('refuses a route from a move that writes a challenge node', () =>
    expect(routeIssues([{ ...ISSUANCE, node: 'board_appeal' }])).toContain(
      'appealRoute xx.issuance_appeal: a route from a move or an overdue clock writes no challenge node, so node must be null',
    ))

  it('refuses a route from an overdue clock that writes a challenge node', () =>
    expect(
      routeIssues([
        {
          ...ISSUANCE,
          key: 'xx.failure_to_act',
          from: { overdueClock: 'xx.bp.decision' },
          node: 'board_appeal',
        },
      ]),
    ).toContain(
      'appealRoute xx.failure_to_act: a route from a move or an overdue clock writes no challenge node, so node must be null',
    ))

  it('refuses a route from a node that writes no node', () =>
    expect(routeIssues([{ ...XX_ROUTE, node: null }])).toContain(
      'appealRoute xx.admin_to_board: a route from a decision node needs the node it writes',
    ))
})

describe('the opening move of an appeal route', () => {
  it('checks it against the version a new case opens on', () =>
    expect(routeIssues([XX_ROUTE], LODGE_IN_VERSION_TWO)).toContain(
      'appealRoute xx.admin_to_board: openWith file is not a transition from the initial state of xx.board_appeal',
    ))

  it('accepts the opening move of the latest version', () =>
    expect(routeIssues([{ ...XX_ROUTE, openWith: 'lodge' }], LODGE_IN_VERSION_TWO)).toEqual([]))
})
