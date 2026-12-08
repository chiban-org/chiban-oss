import type { Lifecycle, LinkKind, PackManifest, StatePack } from '@/features/packs/schema'
import type { SettingKind } from '@/features/packs/schema/vesting'
import { XX_PACK } from './index'
import { XX_BOARD_KEY } from './permitLifecycle'
import { XX_BASE_SUSPENSION_KIND } from './permitSuspension'
import { withPhaseFiveLinks } from './phaseFive'

export const XX_CITATION = {
  label: 'Vellmora Permit Act 9',
  url: 'https://laws.example/vellmora/permit-act',
}

export const XX_BOARD_APPEAL: Lifecycle = {
  key: 'xx.board_appeal',
  version: 1,
  caseKind: 'appeal',
  initial: 'lodged',
  clockRules: ['xx.zba.hearing'],
  states: [
    { key: 'lodged', label: 'Lodged', category: 'intake' },
    { key: 'filed', label: 'Filed', category: 'open' },
    { key: 'decided', label: 'Decided', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'file',
      label: 'File',
      from: 'lodged',
      to: 'filed',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
    {
      key: 'decide',
      label: 'Decide',
      from: 'filed',
      to: 'decided',
      action: { type: 'staff_action' },
      actors: ['official'],
      citation: XX_CITATION,
    },
  ],
}

export const XX_APPEAL_OF = {
  key: 'xx.appeal_of',
  label: 'Appeal of',
  shape: 'child',
  from: 'appeal',
  to: 'application',
  targetsMove: true,
} as const

export const XX_ROUTE = {
  key: 'xx.admin_to_board',
  label: 'Appeal to the board',
  from: { node: 'administrative_decision' },
  lifecycle: 'xx.board_appeal',
  linkKind: 'xx.appeal_of',
  openWith: 'file',
  node: 'board_appeal',
  windowRuleKey: null,
  citation: XX_CITATION,
} as const

export const XX_VESTING = {
  key: 'xx.permit_choice',
  label: 'Permit choice',
  citation: XX_CITATION,
  fixedBy: [{ event: 'received', on: 'case' }],
  settings: ['fee_schedule', 'clock_setting'] as SettingKind[],
}

const base = XX_PACK.manifest

function manifestWith(patch: Record<string, unknown>): unknown {
  return { ...base, ...patch }
}

export function withClockGroups(groups: unknown[]): unknown {
  return manifestWith({ clockGroups: groups })
}

export function withHoldKinds(kinds: unknown[]): unknown {
  return manifestWith({ holdKinds: [...kinds, XX_BASE_SUSPENSION_KIND] })
}

export function withLinkKinds(kinds: unknown[]): unknown {
  return manifestWith({ linkKinds: withPhaseFiveLinks(kinds as LinkKind[]) })
}

export function withVestingKinds(kinds: unknown[]): unknown {
  return manifestWith({ vestingKinds: kinds })
}

export function withLifecycleClockRules(key: string, rules: string[]): unknown {
  return manifestWith({
    lifecycles: (base.lifecycles ?? []).map((l) =>
      l.key === key ? { ...l, clockRules: rules } : l,
    ),
  })
}

export const XX_APPEAL_MANIFEST: PackManifest = {
  ...base,
  lifecycles: [...(base.lifecycles ?? []), XX_BOARD_APPEAL],
  linkKinds: withPhaseFiveLinks([XX_APPEAL_OF]),
}

function withBoardActor(lifecycles: readonly Lifecycle[], actor: string): Lifecycle[] {
  return lifecycles.map((l) =>
    l.key !== XX_BOARD_KEY
      ? l
      : {
          ...l,
          transitions: l.transitions.map((t, i) =>
            i === 0 ? { ...t, actors: [...t.actors, actor] } : t,
          ),
        },
  )
}

export function withSlotActor(pack: StatePack, slot: string): StatePack {
  const m = pack.manifest
  return {
    ...pack,
    manifest: {
      ...m,
      authoritySlots: [
        {
          key: slot,
          label: 'Development review board',
          citation: XX_CITATION,
          boardTypes: ['review_panel'],
          boundBy: 'town',
        },
      ],
      lifecycles: withBoardActor(m.lifecycles ?? [], slot),
    },
  }
}

export function withPhaseFour(pack: StatePack): StatePack {
  const m = pack.manifest
  return {
    ...pack,
    manifest: {
      ...m,
      lifecycles: [...(m.lifecycles ?? []), XX_BOARD_APPEAL],
      clockGroups: [{ key: 'xx.exercise', label: 'Exercise', rules: ['xx.bp.decision'] }],
      holdKinds: [
        XX_BASE_SUSPENSION_KIND,
        {
          key: 'xx.appeal_stay',
          label: 'Stayed by appeal',
          pausesClockGroups: ['xx.exercise'],
          onPlace: [{ type: 'cancel_open_inspections', reason: 'permit_suspended' }],
          onRelease: [{ type: 'restore_review_period' }],
          admitsAppeals: false,
          requires: { fact: 'event', event: 'received', occurred: true },
          releaseOn: { events: ['decided'], clockElapses: ['xx.bp.decision'] },
          statusLabel: 'Stayed by appeal',
          portalStatusLabel: 'Stayed',
          citation: XX_CITATION,
        },
      ],
      linkKinds: withPhaseFiveLinks([
        XX_APPEAL_OF,
        {
          key: 'xx.heard_as',
          label: 'Heard as',
          shape: 'heard_as',
          from: 'appeal',
          to: 'application',
        },
        {
          key: 'xx.member',
          label: 'Member',
          shape: 'project',
          from: 'project_case',
          to: 'application',
          delivers: {
            events: ['project_final_approval'],
            to: { caseKinds: ['application'], inCategory: ['decided'] },
          },
          holdsReach: [
            {
              holdKind: 'xx.appeal_stay',
              to: {
                caseKinds: ['application'],
                classifications: ['xx.building_permit'],
                filed: { before: 'link', after: 'source_event' },
                clockRunning: ['xx.bp.decision'],
                qualifies: { fact: 'event', event: 'received', occurred: true },
              },
            },
          ],
        },
        {
          key: 'xx.relies_on',
          label: 'Relies on',
          shape: 'prerequisite',
          from: 'application',
          to: 'application',
          unmetText: 'Relies on {number}, which is not ready.',
        },
        {
          key: 'xx.series_of',
          label: 'Series of',
          shape: 'vests',
          from: 'application',
          to: 'application',
        },
      ]),
      vestingKinds: [
        {
          ...XX_VESTING,
          fixedBy: [
            { event: 'received', on: 'case' },
            { event: 'issued', on: { link: 'xx.series_of' } },
          ],
          endedBy: ['decided'],
          term: { unit: 'months', value: 36 },
          modes: { fee_schedule: { mode: 'lower_of' }, clock_setting: { mode: 'as_of' } },
          passesBy: 'xx.series_of',
          runsWithLand: true,
          optInLater: ['fee_schedule'],
        },
      ],
      neverVest: ['template'],
      authoritySlots: [
        {
          key: 'xx.private_review',
          label: 'Private plan review',
          citation: XX_CITATION,
          boardTypes: [],
          boundBy: 'party_election',
          actorFor: 'third_party_reviewer',
        },
        {
          key: 'xx.examiner',
          label: 'Hearing examiner',
          citation: XX_CITATION,
          boardTypes: ['review_panel'],
          boundBy: 'town',
          legalEffects: [{ key: 'recommendation', label: 'Recommendation' }],
          perArea: true,
        },
      ],
      orderingSlots: [
        {
          key: 'xx.review_order',
          label: 'Combined review',
          citation: XX_CITATION,
          reviewKinds: [
            { key: 'xx.site_plan_review', label: 'Site plan review', lifecycle: XX_BOARD_KEY },
          ],
          linkKind: 'xx.relies_on',
        },
      ],
      areaKinds: [
        { key: 'xx.city', label: 'City', caseKinds: ['application'] },
        {
          key: 'xx.etj',
          label: 'Extraterritorial jurisdiction',
          citation: XX_CITATION,
          caseKinds: ['application'],
          classifications: ['xx.building_permit'],
          slots: ['xx.examiner'],
        },
      ],
      defaultArea: 'xx.city',
    },
  }
}
