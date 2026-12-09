import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { type Lifecycle, PackManifestSchema } from '@/features/packs/schema'
import { XX_LIFECYCLE, XX_REVIEW_PROCESS } from '@/test/packs/xx/lifecycle'
import { mapState, mapTransition, xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const L = 'lifecycle xx.review_process@1:'

describe('lifecycle graph checks', () => {
  it('accepts the xx lifecycle', () => expect(issuesOf(XX_LIFECYCLE.manifest)).toEqual([]))

  it.each(['nh', 'me', 'ky'])('adds no issue to the %s pack', (id) =>
    expect(issuesOf(packById(id).manifest)).toEqual([]))

  it.each([
    [mapState('before_land_board', { key: 'lodged' }), `${L} duplicate state lodged`],
    [mapTransition('abandon', { key: 'take_up' }), `${L} duplicate transition take_up`],
    [
      (l: Lifecycle) => ({ ...l, initial: 'nowhere' }),
      `${L} initial state nowhere is not declared`,
    ],
    [
      (l: Lifecycle) => ({ ...l, initial: 'abandoned' }),
      `${L} initial state abandoned is terminal`,
    ],
    [
      mapTransition('take_up', { to: 'nowhere' }),
      `${L} transition take_up names undeclared state nowhere`,
    ],
    [
      mapState('lodged', { key: 'draft' }),
      `${L} state key draft is reserved for a case before it opens`,
    ],
    [
      mapState('abandoned', { category: 'open' }),
      `${L} terminal state abandoned has non-terminal category open`,
    ],
    [
      mapState('abandoned', { terminal: undefined }),
      `${L} state abandoned has terminal category closed_other and is not marked terminal`,
    ],
    [
      mapTransition('reconsider', { reopens: undefined }),
      `${L} transition reconsider leaves terminal state land_board_granted without reopens`,
    ],
    [
      mapTransition('reconsider', {
        to: undefined,
        reopens: undefined,
        effects: [{ type: 'supersede', transitions: ['decide'] }],
      }),
      `${L} transition reconsider runs supersede on terminal state land_board_granted without reopens`,
    ],
    [
      mapTransition('reconsider', {
        to: undefined,
        reopens: undefined,
        effects: [{ type: 'reverse_fees', stage: 'at_approval', leaving: ['decided'] }],
      }),
      `${L} transition reconsider runs reverse_fees on terminal state land_board_granted without reopens`,
    ],
    [
      mapTransition('take_up', { reopens: true }),
      `${L} transition take_up has reopens but leaves no terminal state`,
    ],
    [
      mapTransition('reconsider', { actors: ['official'] }),
      `${L} transition reconsider reopens land_board_granted and its actors are neither operation_of_law nor the body that decided it`,
    ],
    [
      mapState('before_land_board', { optional: { bypass: 'nope' } }),
      `${L} optional state before_land_board bypass nope is not a declared transition`,
    ],
    [
      mapState('before_land_board', { optional: { bypass: 'take_up' } }),
      `${L} optional state before_land_board bypass take_up enters the state it skips`,
    ],
  ])('refuses %#', (change, message) =>
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(message))

  it('refuses an unreachable state', () => {
    const pack = xxLifecycleWith((l) => ({
      ...l,
      transitions: l.transitions.filter((t) => t.key !== 'abandon'),
    }))
    expect(issuesOf(pack.manifest)).toContain(`${L} state abandoned is not reachable from lodged`)
  })

  it('refuses a state with no way out', () => {
    const pack = xxLifecycleWith((l) => ({
      ...l,
      transitions: l.transitions.filter((t) => t.key !== 'take_up' && t.key !== 'abandon'),
    }))
    expect(issuesOf(pack.manifest)).toContain(
      `${L} state lodged is not terminal and has no way out`,
    )
  })

  it('refuses a draft state on an inspection lifecycle', () => {
    const renamed = (key: string) => (key === 'requested' ? 'draft' : key)
    const lifecycles = (XX_LIFECYCLE.manifest.lifecycles ?? []).map((l) =>
      l.caseKind !== 'inspection'
        ? l
        : {
            ...l,
            initial: renamed(l.initial),
            states: l.states.map((st) => ({ ...st, key: renamed(st.key) })),
            transitions: l.transitions.map((t) => ({ ...t, from: [t.from].flat().map(renamed) })),
          },
    )
    expect(issuesOf({ ...XX_LIFECYCLE.manifest, lifecycles })).toContain(
      'lifecycle xx.inspection@1: state key draft is reserved for a case before it opens',
    )
  })

  it('refuses a duplicate lifecycle version', () => {
    const pack = xxLifecycleWith((l) => l, { lifecycles: [XX_REVIEW_PROCESS, XX_REVIEW_PROCESS] })
    expect(issuesOf(pack.manifest)).toContain('duplicate lifecycle xx.review_process@1')
  })

  it('checks lifecycle transitions between versions', () => {
    const v2 = {
      ...XX_REVIEW_PROCESS,
      version: 2,
      lifecycleTransitions: [{ fromVersion: 2, states: { lodged: 'nowhere' } }],
    }
    const issues = issuesOf(
      xxLifecycleWith((l) => l, { lifecycles: [XX_REVIEW_PROCESS, v2] }).manifest,
    )
    expect(issues).toContain(
      'lifecycle xx.review_process@2: lifecycleTransitions from version 2 is not earlier',
    )
    expect(issues).toContain(
      'lifecycle xx.review_process@2: lifecycleTransitions maps lodged to undeclared state nowhere',
    )
  })
})
