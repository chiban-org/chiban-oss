import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import type { Lifecycle, LifecycleTransition, PackManifest } from '@/features/packs/schema'
import { lifecycleVersionKeyIssues } from '@/features/packs/schema/lifecycleVersionKeyIssues'
import { XX_HOOK_KEY } from '../hookKeys'
import { issuesOf } from './helpers'
import { XX_COMBINED_KEY, XX_COMBINED_PACK } from './linksAuthority'
import { XX_CHILDREN_PACK, XX_CROSS_KIND_AMEND_PACK } from './linksChildren'
import { XX_SALE_PACK } from './linksParties'
import { WRIT_DECIDES, writPack, XX_WRIT_PACK } from './linksWrit'

const manifest = XX_WRIT_PACK.manifest

function withChildEffect(effect: Record<string, unknown>): PackManifest {
  return {
    ...manifest,
    lifecycles: (manifest.lifecycles ?? []).map((l) => ({
      ...l,
      transitions: l.transitions.map((t) =>
        t.key === 'grant_writ' ? { ...t, effects: [{ type: 'decide_parent', ...effect }] } : t,
      ),
    })),
  }
}

describe('decide_parent in a pack', () => {
  it('accepts the writ pack and every real pack', () => {
    expect(issuesOf(manifest)).toEqual([])
    for (const id of ['nh', 'me', 'ky']) expect(issuesOf(packById(id).manifest)).toEqual([])
  })

  it('refuses a parent move that is a body vote', () =>
    expect(
      issuesOf(
        writPack({
          ...WRIT_DECIDES,
          to: { approved: 'granted' },
          action: { type: 'body_vote', outcomes: ['approved'] },
        }).manifest,
      ),
    ).toContain(
      'lifecycle xx.hook@1: transition writ_decides is fired by decide_parent but its step type is body_vote',
    ))

  it('refuses an outcome the parent ruling does not offer', () =>
    expect(
      issuesOf(withChildEffect({ link: 'xx.writ_of', transition: 'writ_decides', outcome: 'x' })),
    ).toContain(
      'lifecycle xx.hook@1: transition writ_decides is fired by decide_parent with outcome x, which it does not offer',
    ))

  it('refuses a child ruling outcome the parent ruling does not offer, the outcome left implicit', () => {
    const sustained = {
      ...manifest,
      lifecycles: (manifest.lifecycles ?? []).map((l) => ({
        ...l,
        transitions: l.transitions.map((t) =>
          t.key === 'grant_writ'
            ? {
                ...t,
                action: { type: 'court_ruling' as const, outcomes: ['granted', 'sustained'] },
              }
            : t,
        ),
      })),
    }
    expect(issuesOf(sustained)).toContain(
      'lifecycle xx.hook@1: transition writ_decides is fired by decide_parent from grant_writ, whose outcome sustained it does not offer',
    )
  })

  it('keeps the decided parent move in a newer parent version', () => {
    const older = (manifest.lifecycles ?? []).find((l) => l.key === XX_HOOK_KEY) as Lifecycle
    const newer = {
      ...older,
      version: 2,
      transitions: older.transitions.filter((t) => t.key !== 'writ_decides'),
    }
    expect(lifecycleVersionKeyIssues([older, newer], manifest)).toEqual([
      'lifecycle xx.hook@2: drops transition writ_decides, which version 1 names in the decide_parent effect of xx.challenge grant_writ',
      'lifecycle xx.hook@2: drops transition writ_decides, which version 1 names in the decide_parent effect of xx.challenge grant_plain_writ',
    ])
  })
})

function withMove(pack: PackManifest, key: string, patch: Partial<LifecycleTransition>) {
  return {
    ...pack,
    lifecycles: (pack.lifecycles ?? []).map((l) => ({
      ...l,
      transitions: l.transitions.map((t) => (t.key === key ? { ...t, ...patch } : t)),
    })),
  }
}

const children = XX_CHILDREN_PACK.manifest
const sale = XX_SALE_PACK.manifest

describe('child effects and party substitution in a pack', () => {
  it('accepts the children and sale packs, an event emitted on children counting as emitted', () => {
    expect(issuesOf(children)).toEqual([])
    expect(issuesOf(sale)).toEqual([])
    expect(issuesOf(XX_CROSS_KIND_AMEND_PACK.manifest)).toEqual([])
  })

  it('refuses an amended parent move that changes state', () =>
    expect(issuesOf(withMove(children, 'amend_conditions', { to: 'closed' }))).toContain(
      'lifecycle xx.hook@1: transition amend_conditions is fired by amend_parent_conditions but is not a record-only staff action with a required conditions field',
    ))

  it('refuses an amending move with no conditions field', () =>
    expect(
      issuesOf(withMove(children, 'decide_appeal', { action: { type: 'staff_action' } })),
    ).toContain(
      'lifecycle xx.hook@1: transition decide_appeal effect amend_parent_conditions carries no conditions field to amend with',
    ))

  it('refuses children reached through a link kind that does not run to the case', () =>
    expect(
      issuesOf(
        withMove(children, 'reconsider_children', {
          effects: [
            {
              type: 'emit_on_children',
              event: 'xx.reconsideration_opened',
              links: ['xx.citation_of'],
            },
          ],
        }),
      ),
    ).toContain(
      'lifecycle xx.hook@1: transition reconsider_children effect emit_on_children names link xx.citation_of, which the pack does not declare',
    ))

  it('refuses a substituted role the case kind does not name, or a sale without its fields', () => {
    expect(
      issuesOf(
        withMove(sale, 'record_sale', { effects: [{ type: 'substitute_party', role: 'owner' }] }),
      ),
    ).toContain(
      'lifecycle xx.citation@1: transition record_sale effect substitute_party substitutes the owner, which a citation case does not name',
    )
    expect(issuesOf(withMove(sale, 'record_sale', { action: { type: 'staff_action' } }))).toContain(
      'lifecycle xx.citation@1: transition record_sale effect substitute_party needs required fields new_party_name (text) and transferred_on (date)',
    )
  })
})

const combined = XX_COMBINED_PACK.manifest

function withCombinedState(patch: Record<string, unknown>): PackManifest {
  return {
    ...combined,
    lifecycles: (combined.lifecycles ?? []).map((l) =>
      l.key === XX_COMBINED_KEY
        ? { ...l, states: l.states.map((s) => (s.key === 'under_review' ? { ...s, ...patch } : s)) }
        : l,
    ),
  }
}

const VARIANCE = { fact: 'determination', key: 'xx.use_variance', is: true }

function whenless(t: LifecycleTransition): LifecycleTransition {
  if (t.key !== 'decide') return t
  const { when: _dropped, ...rest } = t
  return rest
}

describe('authority set by a case fact in a pack', () => {
  it('accepts the combined board pack', () => expect(issuesOf(combined)).toEqual([]))

  it('refuses a state that declares both authority and authorityBy', () =>
    expect(issuesOf(withCombinedState({ authority: 'land_board' }))).toContain(
      'lifecycle xx.board_combined@1: state under_review declares both authority and authorityBy',
    ))

  it('refuses an undeclared authority and a case authority with no move it may take', () =>
    expect(
      issuesOf(
        withCombinedState({
          authorityBy: {
            cases: [{ when: VARIANCE, authority: 'tree_council' }],
            otherwise: 'harbour_board',
          },
        }),
      ),
    ).toEqual(
      expect.arrayContaining([
        'lifecycle xx.board_combined@1: state under_review authorityBy names undeclared authority harbour_board',
        'lifecycle xx.board_combined@1: state under_review authorityBy gives tree_council no move it may take when its case holds',
      ]),
    ))

  it('refuses an otherwise authority whose move has no when', () =>
    expect(
      issuesOf({
        ...combined,
        lifecycles: (combined.lifecycles ?? []).map((l) =>
          l.key === XX_COMBINED_KEY ? { ...l, transitions: l.transitions.map(whenless) } : l,
        ),
      }),
    ).toContain(
      'lifecycle xx.board_combined@1: state under_review: transition decide lets land_board act with no when, so it is offered when a case holds',
    ))
})
