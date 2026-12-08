import { describe, expect, it } from 'vitest'
import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'
import { EFFECT_KEYS } from './params'
import { EFFECTS } from './registry'
import type { ClockRow, EffectContext } from './types'

const unusedTx = new Proxy(
  {},
  {
    get() {
      throw new Error('the database was queried')
    },
  },
) as Tx

interface PortInit {
  startClock?: 'started' | 'already_running' | 'not_bound'
  parent?: CaseRef | null
  openClock?: ClockRow | null
  outcome?: string
}

function fakePort(init: PortInit) {
  const calls: unknown[][] = []
  const ctx: EffectContext = {
    case: { kind: 'application', id: 'c1' },
    transitionId: 't1',
    outcome: init.outcome ?? null,
    recordedAt: new Date('2027-03-01T16:00:00Z'),
    fromCategory: 'open',
    toCategory: 'open',
    effectiveOn: '2027-01-15' as CivilDate,
    recordedBy: { kind: 'system', job: 'test' },
    payload: {},
    decidedBy: { kind: 'reserved', actor: 'operation_of_law' },
    parent: init.parent ?? null,
    signal: new AbortController().signal,
    lastEventSeq: 7,
    openClock: () => Promise.resolve(init.openClock ?? null),
    startClock: (key, seq) => {
      calls.push(['startClock', key, seq])
      return Promise.resolve(init.startClock ?? 'started')
    },
    emit: (target, key) => {
      calls.push(['emit', target, key])
      return Promise.resolve()
    },
  }
  return { ctx, calls }
}

describe('phase 1 effects', () => {
  it('starts a follow-up from the move and reports an unbound clock', async () => {
    const params = { type: 'start_follow_up', clock: 'xx.sr.record_grant' } as const
    const port = fakePort({ startClock: 'started' })
    expect(await EFFECTS.start_follow_up.apply(unusedTx, port.ctx, params)).toEqual(ok(undefined))
    expect(port.calls).toEqual([['startClock', 'xx.sr.record_grant', 7]])
    const unbound = fakePort({ startClock: 'not_bound' })
    expect(await EFFECTS.start_follow_up.apply(unusedTx, unbound.ctx, params)).toEqual(
      err('clock_not_bound'),
    )
    const running = fakePort({ startClock: 'already_running' })
    expect(await EFFECTS.start_follow_up.apply(unusedTx, running.ctx, params)).toEqual(
      ok(undefined),
    )
  })

  it('emits on the parent and refuses without one', async () => {
    const params = { type: 'emit_on_parent', event: 'xx.child_decided' } as const
    const port = fakePort({ parent: { kind: 'application', id: 'p1' } })
    expect(await EFFECTS.emit_on_parent.apply(unusedTx, port.ctx, params)).toEqual(ok(undefined))
    expect(port.calls).toEqual([['emit', { kind: 'application', id: 'p1' }, 'xx.child_decided']])
    expect(
      await EFFECTS.emit_on_parent.apply(unusedTx, fakePort({ parent: null }).ctx, params),
    ).toEqual(err('no_parent'))
  })

  it('emits only on the outcomes it names, with or without a parent', async () => {
    const params = {
      type: 'emit_on_parent',
      event: 'xx.child_decided',
      outcomes: ['rehearing_denied'],
    } as const
    const granted = fakePort({ parent: null, outcome: 'rehearing_granted' })
    expect(await EFFECTS.emit_on_parent.apply(unusedTx, granted.ctx, params)).toEqual(ok(undefined))
    expect(granted.calls).toEqual([])
    const parent = { kind: 'application', id: 'p1' } as const
    const denied = fakePort({ parent, outcome: 'rehearing_denied' })
    expect(await EFFECTS.emit_on_parent.apply(unusedTx, denied.ctx, params)).toEqual(ok(undefined))
    expect(denied.calls).toEqual([['emit', parent, 'xx.child_decided']])
  })

  it('refuses to adjust a clock that is not open', async () =>
    expect(
      await EFFECTS.adjust_clock.apply(unusedTx, fakePort({ openClock: null }).ctx, {
        type: 'adjust_clock',
        clock: 'xx.sr.decision',
        kind: 'extension',
        days: 14,
        reason: 'x',
      }),
    ).toEqual(err('clock_not_open')))

  it('has a definition for every effect key', () =>
    expect(Object.keys(EFFECTS).sort()).toEqual([...EFFECT_KEYS].sort()))
})
