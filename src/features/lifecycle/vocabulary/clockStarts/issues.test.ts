import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import type {
  ClockRule,
  Lifecycle,
  LifecycleTransition,
  PackManifest,
  StatePack,
} from '@/features/packs/schema'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import {
  field,
  HOURS_CLOCK,
  LIMITATION_CLOCK,
  PRODUCTION_CLOCK,
  withAgreement,
  withClockStartRules,
  withLimitation,
  withTimedClocks,
  XX_AGREEMENT,
  XX_LIMITATION_CASE,
  XX_TIMED_CASE,
} from '@/test/packs/xx/vocabulary/clockStarts'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'

function variant(add: (p: StatePack) => StatePack, lifecycle: Lifecycle): PackManifest {
  const m = add(XX_LIFECYCLE).manifest
  return { ...m, lifecycles: [...(m.lifecycles ?? []), lifecycle] }
}

function swapRule(m: PackManifest, rule: ClockRule): PackManifest {
  return { ...m, rules: m.rules.map((r) => (r.key === rule.key ? rule : r)) }
}

describe('clock start vocabulary checks', () => {
  it('keeps the real packs and the xx variants valid', () => {
    for (const id of ['nh', 'me', 'ky']) expect(issuesOf(packById(id).manifest)).toEqual([])
    expect(issuesOf(variant(withAgreement, XX_AGREEMENT))).toEqual([])
    expect(issuesOf(variant(withLimitation, XX_LIMITATION_CASE))).toEqual([])
    expect(issuesOf(variant(withTimedClocks, XX_TIMED_CASE))).toEqual([])
  })

  it('refuses a payload length whose field is not a date of its move', () => {
    const m = variant(withAgreement, XX_AGREEMENT)
    const length = { ...PRODUCTION_CLOCK.length, field: 'produced' } as ClockRule['length']
    expect(issuesOf(swapRule(m, { ...PRODUCTION_CLOCK, length }))).toContain(
      'clock xx.da.production: field produced is not a date field of state_production',
    )
  })

  it('refuses bars on a rule without the barring consequence, and unknown moves', () => {
    const m = variant(withLimitation, XX_LIMITATION_CASE)
    const plain = { ...LIMITATION_CLOCK, consequence: { kind: 'none_stated', text: 'None.' } }
    expect(issuesOf(swapRule(m, plain as ClockRule))).toContain(
      'clock xx.enf.limitation: bars moves but its consequence is not enforcement_barred',
    )
    expect(issuesOf(swapRule(m, { ...LIMITATION_CLOCK, bars: ['open_case'] }))).toContain(
      'clock xx.enf.limitation: bars open_case, which no lifecycle declares',
    )
  })

  it('refuses an hours length without a start instant', () => {
    const m = variant(withTimedClocks, XX_TIMED_CASE)
    const { startAt: _dropped, ...bare } = HOURS_CLOCK
    expect(issuesOf(swapRule(m, bare))).toContain(
      'clock xx.timed.hours: an hours length needs startAt',
    )
  })

  it('refuses a list effect naming a clock that is not a stated date', () => {
    const m = withClockStartRules(XX_LIFECYCLE, [HOURS_CLOCK], []).manifest
    const lifecycle: Lifecycle = {
      ...XX_AGREEMENT,
      transitions: XX_AGREEMENT.transitions.map((t) =>
        t.key === 'set_milestones'
          ? {
              ...t,
              effects: [
                { type: 'start_clocks_from_list', rule: 'xx.timed.hours', field: 'milestones' },
              ],
            }
          : t,
      ),
    }
    expect(issuesOf({ ...m, lifecycles: [...(m.lifecycles ?? []), lifecycle] })).toContain(
      'transition set_milestones: start_clocks_from_list names clock xx.timed.hours, whose length is not stated_date',
    )
  })

  it('keeps a barred move in every later version of the lifecycle', () => {
    const m = variant(withLimitation, XX_LIMITATION_CASE)
    const next: Lifecycle = {
      ...XX_LIMITATION_CASE,
      version: 2,
      transitions: XX_LIMITATION_CASE.transitions.filter((t) => t.key !== 'open_enforcement'),
    }
    expect(issuesOf({ ...m, lifecycles: [...(m.lifecycles ?? []), next] })).toContain(
      'lifecycle xx.limitation_case@2: drops transition open_enforcement, which version 1 names in clock xx.enf.limitation bars',
    )
  })

  it('refuses an instance field that is not a required field of its move', () => {
    const m = variant(withAgreement, XX_AGREEMENT)
    const withMeet = (change: (t: LifecycleTransition) => LifecycleTransition): PackManifest => ({
      ...m,
      lifecycles: (m.lifecycles ?? []).map((l) =>
        l.key === XX_AGREEMENT.key
          ? {
              ...l,
              transitions: l.transitions.map((t) => (t.key === 'meet_milestone' ? change(t) : t)),
            }
          : l,
      ),
    })
    expect(issuesOf(withMeet((t) => ({ ...t, instanceField: 'milestone_id' })))).toContain(
      'transition meet_milestone: instanceField milestone_id is not a required field of the move',
    )
    const optional = withMeet((t) => ({
      ...t,
      action: {
        type: 'staff_action',
        extraFields: [{ ...field('milestone', 'Milestone', 'text'), required: false }],
      },
    }))
    expect(issuesOf(optional)).toContain(
      'transition meet_milestone: instanceField milestone is not a required field of the move',
    )
  })

  it('refuses an hours length that moves its start or counts backwards', () => {
    const m = variant(withTimedClocks, XX_TIMED_CASE)
    const cutoff = { ...HOURS_CLOCK, cutoff: { minute: 17 * 60 } }
    const offset = {
      ...HOURS_CLOCK,
      deliveryOffset: { field: 'sent_by', unit: 'days', days: { mail: 3, hand: 0 } },
    } as const
    const before = { ...HOURS_CLOCK, clockType: 'notice_lead', direction: 'before' } as const
    expect(issuesOf(swapRule(m, cutoff))).toContain(
      'clock xx.timed.hours: an hours length cannot take a cutoff',
    )
    expect(issuesOf(swapRule(m, offset))).toContain(
      'clock xx.timed.hours: an hours length cannot take a deliveryOffset',
    )
    expect(issuesOf(swapRule(m, before))).toContain(
      'clock xx.timed.hours: an hours length cannot take direction before',
    )
  })
})
