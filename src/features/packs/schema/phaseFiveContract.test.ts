import { describe, expect, it } from 'vitest'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'
import { packById } from '@/features/packs/registry'
import {
  type ClockRule,
  LengthSchema,
  type Lifecycle,
  OperationOfLawSpecSchema,
  type PackManifest,
  PackManifestSchema,
  type PackRule,
  type StatePack,
} from '@/features/packs/schema'
import { countingProfileIssues } from '@/features/packs/schema/countingProfiles'
import type { DisclosureRule } from '@/features/packs/schema/disclosureRules'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { XX_WETLAND_PREREQUISITE } from '@/test/packs/xx/wetlandPrerequisite'

const RECORDS_ACT = {
  label: 'Vellmora Records Act 2',
  url: 'https://laws.example/vellmora/records-act',
}

function issuesOf(pack: StatePack): string[] {
  const parsed = PackManifestSchema.safeParse(pack.manifest)
  return [
    ...(parsed.success ? [] : parsed.error.issues.map((i) => i.message)),
    ...countingProfileIssues(pack),
  ]
}

function withManifest(patch: Partial<PackManifest>): StatePack {
  return { ...XX_PACK, manifest: { ...XX_PACK.manifest, ...patch } }
}

const PROMPTLY: PackRule = {
  kind: 'clock',
  key: 'xx.rtk.promptly',
  version: 1,
  label: 'Promptly answered records request',
  citation: RECORDS_ACT,
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'received',
  length: { unit: 'none' },
  direction: 'after',
  consequence: { kind: 'lifecycle_outcome', text: 'The request is denied by law.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

function withTransition(
  extra: Partial<Lifecycle['transitions'][number]>,
  clock: PackRule = PROMPTLY,
): StatePack {
  const lifecycle: Lifecycle = {
    key: 'xx.records_promptly',
    version: 1,
    caseKind: 'records_request',
    initial: 'open',
    states: [
      { key: 'open', label: 'Open', category: 'open' },
      { key: 'denied', label: 'Denied', category: 'closed_denied', terminal: true },
    ],
    transitions: [
      {
        key: 'deemed_denied',
        label: 'Denied by law',
        from: 'open',
        to: 'denied',
        action: { type: 'staff_action' },
        actors: ['operation_of_law'],
        citation: RECORDS_ACT,
        ...extra,
      },
    ],
  }
  const m = XX_PACK.manifest
  return withManifest({
    rules: [...m.rules, clock],
    lifecycles: [...(m.lifecycles ?? []), lifecycle],
  })
}

function withRule(rule: PackRule): StatePack {
  return withManifest({
    rules: XX_PACK.manifest.rules.map((r) => (r.key === rule.key ? rule : r)),
  })
}

const XX_RTK_RESPONSE = XX_PACK.manifest.rules.find(
  (r): r is ClockRule => r.kind === 'clock' && r.key === 'xx.rtk.response',
) as ClockRule

const XX_CASE_DISCLOSURE: DisclosureRule = {
  caseKind: 'enforcement_case',
  disclosable: { fact: 'event', event: 'received', occurred: true },
  citation: RECORDS_ACT,
}

function withDisclosure(disclosure: DisclosureRule[]): StatePack {
  return withManifest({ disclosure })
}

describe('phase 5 contract additions', () => {
  it('parses a clock with no due date and a town target', () =>
    expect(
      LengthSchema.safeParse({
        unit: 'none',
        townTarget: { setting: 'xx.rtk.target_days', unit: 'business_days' },
      }).success,
    ).toBe(true))

  it('refuses a town target that names no town setting', () =>
    expect(
      issuesOf(
        withTransition(
          {},
          {
            ...PROMPTLY,
            length: {
              unit: 'none',
              townTarget: { setting: 'xx.rtk.target_days', unit: 'business_days' },
            },
          },
        ),
      ),
    ).toContain('clock xx.rtk.promptly townTarget xx.rtk.target_days is not a town_setting'))

  it('fires an on_record move only on a clock with no due date', () => {
    const onRecord = {
      operationOfLaw: {
        clock: 'xx.rtk.promptly',
        trigger: 'on_record' as const,
        effectiveOn: 'request_on' as const,
      },
    }
    expect(issuesOf(withTransition(onRecord))).toEqual([])
    expect(
      issuesOf(withTransition(onRecord, { ...PROMPTLY, length: { unit: 'days', value: 10 } })),
    ).toContain(
      'lifecycle xx.records_promptly@1: transition deemed_denied: an on_record move needs xx.rtk.promptly to have no due date',
    )
  })

  it('accepts the on_record trigger only with a request_on date', () => {
    expect(
      OperationOfLawSpecSchema.safeParse({
        clock: 'xx.rtk.promptly',
        trigger: 'on_record',
        effectiveOn: 'request_on',
      }).success,
    ).toBe(true)
    expect(
      issuesOf(
        withTransition({
          operationOfLaw: {
            clock: 'xx.rtk.promptly',
            trigger: 'on_record',
            effectiveOn: 'fired_on',
          },
        }),
      ),
    ).toContain(
      'lifecycle xx.records_promptly@1: transition deemed_denied: an on_record move takes effect on its own date',
    )
  })

  it('refuses a clock naming an undeclared counting profile', () =>
    expect(issuesOf(withRule({ ...XX_RTK_RESPONSE, countingProfile: 'xx.nowhere' }))).toContain(
      'rule xx.rtk.response: counting profile xx.nowhere is not declared',
    ))

  it('accepts a clock naming a declared counting profile', () =>
    expect(
      issuesOf({
        ...withRule({ ...XX_RTK_RESPONSE, countingProfile: 'xx.records_calendar' }),
        countingProfiles: { 'xx.records_calendar': XX_PACK.counting },
      }),
    ).toEqual([]))

  it('refuses two disclosure rules for one kind', () =>
    expect(issuesOf(withDisclosure([XX_CASE_DISCLOSURE, XX_CASE_DISCLOSURE]))).toContain(
      'disclosure: enforcement_case has two rules',
    ))

  it('moves every pack to 0.19.0', () => {
    for (const id of ['nh', 'me', 'ky']) expect(packById(id).manifest.version).toBe('0.19.0')
    expect(XX_PACK.manifest.version).toBe('0.19.0')
  })

  it('keeps every real pack valid', () => {
    for (const id of ['nh', 'me', 'ky']) expect(issuesOf(packById(id))).toEqual([])
    expect(issuesOf(XX_PACK)).toEqual([])
    expect(issuesOf(XX_CITATION)).toEqual([])
  })

  it('declares the phase 5 link kinds', () => {
    const keys = (pack: StatePack) => (pack.manifest.linkKinds ?? []).map((k) => k.key)
    expect(keys(packById('nh'))).toEqual(
      expect.arrayContaining([
        'nh.order_of',
        'nh.inspection_of',
        'nh.order_appeal_of',
        'nh.notice_appeal_of',
      ]),
    )
    expect(keys(packById('me'))).toContain('me.inspection_of')
    expect(keys(packById('ky'))).toEqual(
      expect.arrayContaining(['ky.citation_of', 'ky.inspection_of']),
    )
    expect(keys(XX_PACK)).toEqual(
      expect.arrayContaining([
        'xx.order_of',
        'xx.inspection_of',
        'xx.order_appeal_of',
        'xx.notice_appeal_of',
      ]),
    )
    expect(keys(XX_CITATION)).toContain('xx.citation_of')
    expect(keys(XX_WETLAND_PREREQUISITE)).toEqual(
      expect.arrayContaining(['xx.order_of', 'xx.inspection_of']),
    )
  })

  it('registers a hook for every phase 5 kind', () => {
    for (const kind of [
      'enforcement_case',
      'enforcement_order',
      'citation',
      'inspection',
      'records_request',
    ] as const) {
      expect(CASE_KIND_HOOKS[kind]).toBeDefined()
    }
  })
})
