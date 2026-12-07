import { describe, expect, it } from 'vitest'
import type { LifecycleTransition, PackManifest, PackRule } from '@/features/packs/schema'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_PERMIT_KEY } from '@/test/packs/xx/permitLifecycle'
import { withPhaseFour } from '@/test/packs/xx/phaseFourFields'

const PLAN_APPROVED = 'xx.plan_approved'
const UNUSED = `event ${PLAN_APPROVED} is used by nothing`

function emittingManifest(): PackManifest {
  const m = withPhaseFour(XX_PACK).manifest
  return {
    ...m,
    events: [...(m.events ?? []), { key: PLAN_APPROVED, label: 'Plan approved' }],
    lifecycles: (m.lifecycles ?? []).map((l) =>
      l.key !== XX_PERMIT_KEY
        ? l
        : {
            ...l,
            transitions: l.transitions.map((t) =>
              t.key === 'issue' ? { ...t, emits: [...(t.emits ?? []), PLAN_APPROVED] } : t,
            ),
          },
    ),
  }
}

function issuesOf(manifest: PackManifest): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const GATE: PackRule = {
  kind: 'gate',
  key: 'xx.plan_gate',
  version: 1,
  label: 'Plan approved',
  citation: { label: 'Vellmora Permit Act 15', url: 'https://laws.example/vellmora/permit-act' },
  gateKind: 'statutory',
  appliesTo: ['decided'],
  overridePolicy: { policy: 'fixed' },
  condition: { fact: 'event', event: PLAN_APPROVED, occurred: true },
}

describe('an event whose only consumer is a phase 4 field', () => {
  it('reports an emitted event nothing reads', () =>
    expect(issuesOf(emittingManifest())).toContain(UNUSED))

  it('counts a vesting kind fixed by it', () => {
    const m = emittingManifest()
    const vestingKinds = (m.vestingKinds ?? []).map((v) => ({
      ...v,
      fixedBy: [...v.fixedBy, { event: PLAN_APPROVED, on: 'case' as const }],
    }))
    expect(issuesOf({ ...m, vestingKinds })).not.toContain(UNUSED)
  })

  it('counts a vesting kind ended by it', () => {
    const m = emittingManifest()
    const vestingKinds = (m.vestingKinds ?? []).map((v) => ({
      ...v,
      endedBy: [...(v.endedBy ?? []), PLAN_APPROVED],
    }))
    expect(issuesOf({ ...m, vestingKinds })).not.toContain(UNUSED)
  })

  it('counts an election move reopened by it', () => {
    const m = emittingManifest()
    const elect: LifecycleTransition = {
      key: 'elect',
      label: 'Record the applicant election of rules',
      from: ['submitted'],
      action: { type: 'elect_version', settings: ['fee_schedule'], reopenedBy: [PLAN_APPROVED] },
      actors: ['applicant', 'official'],
    }
    const lifecycles = (m.lifecycles ?? []).map((l) =>
      l.key === XX_PERMIT_KEY ? { ...l, transitions: [...l.transitions, elect] } : l,
    )
    expect(issuesOf({ ...m, lifecycles })).not.toContain(UNUSED)
  })

  it('counts a gate condition naming it', () => {
    const m = emittingManifest()
    expect(issuesOf({ ...m, rules: [...m.rules, GATE] })).not.toContain(UNUSED)
  })

  it('counts a link match naming it', () => {
    const m = emittingManifest()
    const linkedGate: PackRule = {
      ...GATE,
      condition: {
        fact: 'linked',
        link: 'xx.relies_on',
        quantifier: 'none',
        match: { direction: 'outgoing', event: PLAN_APPROVED },
      },
    }
    expect(issuesOf({ ...m, rules: [...m.rules, linkedGate] })).not.toContain(UNUSED)
  })

  it('counts a hold kind released by it', () => {
    const m = emittingManifest()
    const holdKinds = (m.holdKinds ?? []).map((k) => ({
      ...k,
      releaseOn: { ...k.releaseOn, events: [...(k.releaseOn?.events ?? []), PLAN_APPROVED] },
    }))
    expect(issuesOf({ ...m, holdKinds })).not.toContain(UNUSED)
  })

  it('counts a link kind that delivers it', () => {
    const m = emittingManifest()
    const linkKinds = (m.linkKinds ?? []).map((k) =>
      k.delivers === undefined
        ? k
        : { ...k, delivers: { ...k.delivers, events: [...k.delivers.events, PLAN_APPROVED] } },
    )
    expect(issuesOf({ ...m, linkKinds })).not.toContain(UNUSED)
  })

  it('counts a hold kind whose placement requires it', () => {
    const m = emittingManifest()
    const holdKinds = (m.holdKinds ?? []).map((k) => ({
      ...k,
      requires: { fact: 'event' as const, event: PLAN_APPROVED, occurred: true },
    }))
    expect(issuesOf({ ...m, holdKinds })).not.toContain(UNUSED)
  })
})
