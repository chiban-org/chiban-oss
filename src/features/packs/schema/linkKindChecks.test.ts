import { describe, expect, it } from 'vitest'
import { LINK_KEY, manifestOfLink, REACH } from '@/features/packs/probes/linkKindFixtures'
import { packById } from '@/features/packs/registry'
import { type LinkKind, type PackManifest, PackManifestSchema } from '@/features/packs/schema'
import { appealRouteIssues } from '@/features/packs/schema/appealRoutes'
import type { MemberFilter } from '@/features/packs/schema/linkKindFields'
import { packPartIssues } from '@/features/packs/schema/packPartIssues'
import { XX_PACK } from '@/test/packs/xx'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { XX_APPEAL_MANIFEST, XX_ROUTE } from '@/test/packs/xx/phaseFourFields'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'

const UNMARKED: PackManifest = {
  ...XX_APPEAL_MANIFEST,
  linkKinds: (XX_APPEAL_MANIFEST.linkKinds ?? []).map((k) => {
    if (k.key !== XX_ROUTE.linkKind) return k
    const { targetsMove: _dropped, ...rest } = k
    return rest
  }),
}

const ROUTE_SENTENCE = `appealRoute ${XX_ROUTE.key}: linkKind ${XX_ROUTE.linkKind} targets a move but does not declare targetsMove`

const MOVE_ROUTE = { ...XX_ROUTE, from: { transitions: ['issue'] }, node: null }
const OVERDUE_ROUTE = { ...XX_ROUTE, from: { overdueClock: 'xx.sr.decision' }, node: null }

function withTargetedCondition(): PackManifest {
  const m = XX_LIFECYCLE.manifest
  return {
    ...m,
    lifecycles: (m.lifecycles ?? []).map((l) => ({
      ...l,
      transitions: l.transitions.map((t) =>
        t.key === 'abandon'
          ? {
              ...t,
              when: {
                fact: 'linked',
                link: 'xx.related',
                quantifier: 'none',
                match: { targetsTransition: ['take_up'] },
              },
            }
          : t,
      ),
    })),
  }
}

function reachWith(qualifies: MemberFilter['qualifies']): LinkKind {
  const to = { ...(REACH.delivers?.to ?? { caseKinds: ['application'] }), qualifies }
  return { ...REACH, delivers: { events: REACH.delivers?.events ?? [], to } }
}

describe('link kinds that target a move', () => {
  it('refuses a node or move route whose link kind does not declare targetsMove', () => {
    expect(appealRouteIssues([XX_ROUTE], UNMARKED)).toContain(ROUTE_SENTENCE)
    expect(appealRouteIssues([MOVE_ROUTE], UNMARKED)).toContain(ROUTE_SENTENCE)
  })

  it('accepts an overdue clock route on such a link kind', () =>
    expect(appealRouteIssues([OVERDUE_ROUTE], UNMARKED)).not.toContain(ROUTE_SENTENCE))

  it('refuses a linked condition with targetsTransition on such a link kind', () =>
    expect(issuesOf(withTargetedCondition())).toContainEqual(
      expect.stringContaining(
        'names link xx.related with targetsTransition, which does not declare targetsMove',
      ),
    ))
})

describe('member filter conditions', () => {
  it('checks a delivered filter as a lifecycle condition is checked', () =>
    expect(
      issuesOf(
        manifestOfLink(reachWith({ fact: 'event', event: 'xx.never_sent', occurred: true })),
      ),
    ).toContain(
      `linkKind ${LINK_KEY}: delivers.to.qualifies condition names event xx.never_sent, which nothing emits`,
    ))

  it('counts an event read only inside a member filter as used', () => {
    const base = manifestOfLink(
      reachWith({ fact: 'event', event: 'xx.reach_probe_seen', occurred: true }),
    )
    const manifest: PackManifest = {
      ...base,
      events: [...(base.events ?? []), { key: 'xx.reach_probe_seen', label: 'Seen' }],
      lifecycles: (base.lifecycles ?? []).map((l, i) =>
        i === 0
          ? {
              ...l,
              transitions: l.transitions.map((t, j) =>
                j === 0 ? { ...t, emits: [...(t.emits ?? []), 'xx.reach_probe_seen'] } : t,
              ),
            }
          : l,
      ),
    }
    expect(issuesOf(manifest).filter((i) => i.includes('xx.reach_probe_seen'))).toEqual([])
  })
})

describe('the real packs and the base xx pack', () => {
  it.each(['nh', 'me', 'ky'])('adds no issue to %s', (id) => {
    const pack = packById(id)
    expect(issuesOf(pack.manifest)).toEqual([])
    expect(packPartIssues(PackManifestSchema.parse(pack.manifest), pack)).toEqual([])
  })

  it('adds no issue to the base xx pack', () => {
    expect(issuesOf(XX_PACK.manifest)).toEqual([])
    expect(packPartIssues(PackManifestSchema.parse(XX_PACK.manifest), XX_PACK)).toEqual([])
  })
})
