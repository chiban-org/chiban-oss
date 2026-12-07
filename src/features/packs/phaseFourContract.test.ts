import { describe, expect, it } from 'vitest'
import { MOVE_PURPOSES } from '@/features/lifecycle/purposes'
import { packById } from '@/features/packs/registry'
import { type LifecycleTransition, PackManifestSchema } from '@/features/packs/schema'
import { AppealRouteSchema, appealRouteIssues } from '@/features/packs/schema/appealRoutes'
import { XX_PACK } from '@/test/packs/xx'
import { XX_PERMIT_KEY } from '@/test/packs/xx/permitLifecycle'
import {
  withClockGroups,
  withHoldKinds,
  withLifecycleClockRules,
  withLinkKinds,
  withPhaseFour,
  withSlotActor,
  withVestingKinds,
  XX_APPEAL_MANIFEST,
  XX_CITATION,
  XX_ROUTE,
  XX_VESTING,
} from '@/test/packs/xx/phaseFourFields'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

function routeIssues(routes: unknown[]): string[] {
  return appealRouteIssues(routes, XX_APPEAL_MANIFEST)
}

function withElection(actors: string[]) {
  const m = withPhaseFour(XX_PACK).manifest
  const elect: LifecycleTransition = {
    key: 'elect',
    label: 'Record the applicant election of rules',
    from: ['submitted'],
    action: { type: 'elect_version', settings: ['fee_schedule'] },
    actors,
  }
  return {
    ...m,
    lifecycles: (m.lifecycles ?? []).map((l) =>
      l.key === XX_PERMIT_KEY ? { ...l, transitions: [...l.transitions, elect] } : l,
    ),
  }
}

const ALL_PACKS = [packById('nh'), packById('me'), packById('ky'), XX_PACK]

describe('phase 4 contract additions', () => {
  it('accepts the phase 4 fields on the xx base pack', () =>
    expect(issuesOf(withPhaseFour(XX_PACK).manifest)).toEqual([]))

  it('keeps every phase 4 field it parses', () => {
    const manifest = withPhaseFour(XX_PACK).manifest
    const parsed = PackManifestSchema.parse(manifest)
    const parts = (m: typeof manifest) => ({
      clockGroups: m.clockGroups,
      holdKinds: m.holdKinds,
      linkKinds: m.linkKinds,
      vestingKinds: m.vestingKinds,
      neverVest: m.neverVest,
      authoritySlots: m.authoritySlots,
      orderingSlots: m.orderingSlots,
      areaKinds: m.areaKinds,
      defaultArea: m.defaultArea,
      appealLifecycle: m.lifecycles?.find((l) => l.caseKind === 'appeal'),
    })
    expect(parts(parsed)).toEqual(parts(manifest))
  })

  it('refuses a clock group naming a missing rule', () =>
    expect(
      issuesOf(withClockGroups([{ key: 'xx.exercise', label: 'Exercise', rules: ['xx.nope'] }])),
    ).toContain('clockGroup xx.exercise: rule xx.nope is not a clock rule'))

  it('refuses a hold kind pausing an undeclared group', () =>
    expect(
      issuesOf(withHoldKinds([{ key: 'xx.stay', label: 'Stay', pausesClockGroups: ['xx.none'] }])),
    ).toContain('holdKind xx.stay: pausesClockGroups names xx.none, which is not declared'))

  it('refuses an effect on placement that is not a hold effect', () =>
    expect(
      issuesOf(
        withHoldKinds([
          { key: 'xx.stay', label: 'Stay', onPlace: [{ type: 'supersede', transitions: ['x'] }] },
        ]),
      ),
    ).toContain('holdKind xx.stay: onPlace effect supersede is not a hold effect'))

  it('accepts restore_review_period on release', () =>
    expect(
      issuesOf(
        withHoldKinds([
          { key: 'xx.stay', label: 'Stay', onRelease: [{ type: 'restore_review_period' }] },
        ]),
      ),
    ).toEqual([]))

  it('refuses a project link kind from an application', () =>
    expect(
      issuesOf(
        withLinkKinds([
          {
            key: 'xx.member',
            label: 'Member',
            shape: 'project',
            from: 'application',
            to: 'application',
          },
        ]),
      ),
    ).toContain('linkKind xx.member: shape project needs from project_case and to any case kind'))

  it('refuses clock rules on an application lifecycle', () =>
    expect(issuesOf(withLifecycleClockRules('xx.permit', ['xx.bp.decision']))).toContain(
      'lifecycle xx.permit@1: clockRules is for case kinds other than application',
    ))

  it('refuses a route whose openWith does not leave the initial state', () =>
    expect(routeIssues([{ ...XX_ROUTE, openWith: 'decide' }])).toContain(
      'appealRoute xx.admin_to_board: openWith decide is not a transition from the initial state of xx.board_appeal',
    ))

  it('refuses a route with no lifecycle', () =>
    expect(
      routeIssues([
        {
          key: 'xx.legacy',
          label: 'Legacy',
          from: { node: 'administrative_decision' },
          node: 'board_appeal',
          windowRuleKey: null,
          citation: XX_CITATION,
        },
      ]),
    ).toEqual(['appealRoute 0: does not parse']))

  it('refuses a vesting mode outside the list', () =>
    expect(
      issuesOf(
        withVestingKinds([{ ...XX_VESTING, modes: { fee_schedule: { mode: 'cheapest' } } }]),
      ),
    ).toContain(
      'vestingKind xx.permit_choice: mode for fee_schedule is not one of as_of, window, lower_of, vested_quantity',
    ))

  it('refuses a vesting kind that runs with the land and names no link to pass by', () =>
    expect(issuesOf(withVestingKinds([{ ...XX_VESTING, runsWithLand: true }]))).toContain(
      'vestingKind xx.permit_choice: runsWithLand needs passesBy, the vests link a later case on the parcel receives it by',
    ))

  it('refuses a vesting kind ended by an undeclared event', () =>
    expect(issuesOf(withVestingKinds([{ ...XX_VESTING, endedBy: ['xx.nope'] }]))).toContain(
      'vestingKind xx.permit_choice: endedBy event xx.nope is not declared',
    ))

  it('refuses a vesting kind that vests local options', () =>
    expect(
      issuesOf(
        withVestingKinds([
          {
            ...XX_VESTING,
            settings: ['fee_schedule', 'local_options'],
            optInLater: ['local_options'],
          },
        ]),
      ),
    ).toEqual(
      expect.arrayContaining([
        'vestingKind xx.permit_choice: settings names local_options, which is captured at submission and cannot vest',
        'vestingKind xx.permit_choice: optInLater names local_options, which is captured at submission and cannot vest',
      ]),
    ))

  it('refuses an election move an applicant records with no staff actor beside it', () =>
    expect(issuesOf(withElection(['applicant']))).toEqual([
      expect.stringMatching(/transition elect is an election the applicant records/),
    ]))

  it('accepts an election move listing a staff actor beside the applicant', () =>
    expect(issuesOf(withElection(['applicant', 'official']))).toEqual([]))

  it('accepts an authority slot key as an actor', () =>
    expect(issuesOf(withSlotActor(XX_PACK, 'xx.drb').manifest)).toEqual([]))

  it('lists the appeal purposes', () =>
    expect(MOVE_PURPOSES).toEqual(expect.arrayContaining(['uphold', 'overturn'])))

  it('bumps every pack to 0.16.0', () =>
    expect(ALL_PACKS.map((p) => p.manifest.version)).toEqual([
      '0.16.0',
      '0.16.0',
      '0.16.0',
      '0.16.0',
    ]))

  it('refuses an ordering slot whose link kind cannot express a prerequisite', () => {
    const m = withPhaseFour(XX_PACK).manifest
    const orderingSlots = (m.orderingSlots ?? []).map((s) => ({ ...s, linkKind: 'xx.heard_as' }))
    expect(issuesOf({ ...m, orderingSlots })).toContain(
      'orderingSlot xx.review_order: linkKind xx.heard_as is not a prerequisite link kind',
    )
  })

  it('parses every pack route with the new schema and keeps every field', () => {
    for (const pack of ALL_PACKS) {
      expect(pack.appealRoutes.map((r) => AppealRouteSchema.safeParse(r).data)).toEqual(
        pack.appealRoutes,
      )
    }
  })
})
