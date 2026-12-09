import { describe, expect, it } from 'vitest'
import type { Lifecycle, PackManifest } from '@/features/packs/schema'
import { appealRouteIssues } from '@/features/packs/schema/appealRoutes'
import { XX_APPEAL_MANIFEST, XX_BOARD_APPEAL, XX_ROUTE } from '@/test/packs/xx/phaseFourFields'

const ISSUANCE = {
  ...XX_ROUTE,
  key: 'xx.issuance_appeal',
  from: { transitions: ['issue'] },
  node: null,
}

const issuesOf = (route: unknown, m: PackManifest = XX_APPEAL_MANIFEST) =>
  appealRouteIssues([route], m)

function filedBy(actors: string[]): PackManifest {
  const board: Lifecycle = {
    ...XX_BOARD_APPEAL,
    transitions: XX_BOARD_APPEAL.transitions.map((t) => (t.key === 'file' ? { ...t, actors } : t)),
  }
  return {
    ...XX_APPEAL_MANIFEST,
    lifecycles: (XX_APPEAL_MANIFEST.lifecycles ?? []).map((l) => (l.key === board.key ? board : l)),
    lifecycleRoles: [{ key: 'xx.zoning_officer', label: 'Zoning officer' }],
  }
}

describe('who may file an appeal through a route', () => {
  it('accepts an opening move that staff file as the official', () =>
    expect(issuesOf(ISSUANCE, filedBy(['official']))).toEqual([]))

  it('accepts an opening move that staff file under a lifecycle role', () =>
    expect(issuesOf(ISSUANCE, filedBy(['xx.zoning_officer']))).toEqual([]))

  it('refuses an opening move only the town clerk may make', () =>
    expect(issuesOf(ISSUANCE, filedBy(['town_clerk']))).toContain(
      'appealRoute xx.issuance_appeal: openWith file lists only town_clerk, so staff cannot file it as official or a lifecycle role',
    ))
})

describe('the case a route links its appeal to', () => {
  it('refuses a link kind that cannot target the case owning the appealed move', () =>
    expect(issuesOf({ ...ISSUANCE, linkKind: 'xx.order_appeal_of' })).toContain(
      'appealRoute xx.issuance_appeal: linkKind xx.order_appeal_of links to enforcement_order, but the appealed case is application',
    ))

  it('refuses a link kind from a decision node that does not target an application', () =>
    expect(issuesOf({ ...XX_ROUTE, linkKind: 'xx.order_appeal_of' })).toContain(
      `appealRoute ${XX_ROUTE.key}: linkKind xx.order_appeal_of links to enforcement_order, but the appealed case is application`,
    ))

  it('accepts a link kind to the case kind owning the appealed move', () =>
    expect(
      issuesOf({
        ...ISSUANCE,
        key: 'xx.notice_appeal',
        linkKind: 'xx.notice_appeal_of',
        from: { transitions: ['send_notice'] },
      }),
    ).toEqual([]))
})
