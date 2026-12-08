import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enteredBy } from '@/features/lifecycle/entered'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { setActivePackForTest } from '@/features/packs/registry'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { openedPurposeCase, withKindHook } from '@/test/lifecycleKindPurposeFixtures'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (s: string) => new Date(`${s}T16:00:00Z`)
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('moveCase', () => {
  it('writes the records alias beside received', async () => {
    const ref = await openedPurposeCase(handle.db, 'records_request', '2027-01-05')
    expect((await caseEventsFor(handle.db, ref)).map((e) => e.key)).toEqual([
      'received',
      'rtk_request_received',
    ])
  })

  it('moves a case by purpose and reads its row version under the lock', async () => {
    const ref = await openedPurposeCase(handle.db, 'enforcement_case', '2027-01-05')
    const staff = await staffActor(handle.db, 'admin')
    const moved = await handle.db.transaction((tx) =>
      moveCase(
        tx,
        staff,
        { case: ref, purpose: 'resolve', outcome: 'other', effectiveOn: d('2027-01-06') },
        signal,
        at('2027-01-06'),
      ),
    )
    expect(moved).toMatchObject({ ok: true, value: { state: 'b', rowVersion: 3 } })
  })

  it('refuses a person a personless purpose', async () => {
    const ref = await openedPurposeCase(handle.db, 'enforcement_case', '2027-01-05')
    const staff = await staffActor(handle.db, 'admin')
    const moved = await handle.db.transaction((tx) =>
      moveCase(tx, staff, { case: ref, purpose: 'record_order' }, signal, at('2027-01-06')),
    )
    expect(moved).toMatchObject({ ok: false, error: 'forbidden' })
  })

  it('uses the kind recorder capability, not the step default', async () => {
    const ref = await openedPurposeCase(handle.db, 'records_request', '2027-01-05')
    const applicationManageOnly = await staffActor(handle.db, 'admin')
    const moved = await withKindHook(
      'records_request',
      { recorderCapability: () => 'rtk.manage' },
      () =>
        handle.db.transaction((tx) =>
          moveCase(
            tx,
            applicationManageOnly,
            { case: ref, purpose: 'resolve', outcome: 'other' },
            signal,
            at('2027-01-06'),
          ),
        ),
    )
    expect(moved).toMatchObject({ ok: false, error: 'forbidden' })
  })

  it('lists a move only to staff holding the kind recorder capability', async () => {
    const ref = await openedPurposeCase(handle.db, 'records_request', '2027-01-05')
    const applicationManageOnly = await staffActor(handle.db, 'admin')
    const keys = async () =>
      (await availableMoves(handle.db, ref, applicationManageOnly, signal, at('2027-01-06'))).map(
        (m) => m.transitionKey,
      )
    expect(await keys()).toEqual([])
    expect(
      await withKindHook(
        'records_request',
        { recorderCapability: () => 'application.manage' },
        keys,
      ),
    ).toEqual(['resolve'])
  })

  it('returns the outcome of the move that entered the state', async () => {
    const ref = await openedPurposeCase(handle.db, 'records_request', '2027-01-05')
    const staff = await staffActor(handle.db, 'records_custodian')
    await handle.db.transaction((tx) =>
      moveCase(
        tx,
        staff,
        { case: ref, purpose: 'resolve', outcome: 'acknowledged' },
        signal,
        at('2027-01-06'),
      ),
    )
    expect(await enteredBy(handle.db, ref)).toMatchObject({
      purpose: 'resolve',
      outcome: 'acknowledged',
    })
  })

  it('refuses an application', async () => {
    const staff = await staffActor(handle.db, 'admin')
    const moved = await handle.db.transaction((tx) =>
      moveCase(
        tx,
        staff,
        {
          case: { kind: 'application', id: '00000000-0000-0000-0000-000000000000' },
          purpose: 'close',
        },
        signal,
        at('2027-01-06'),
      ),
    )
    expect(moved).toMatchObject({ ok: false, error: 'invalid_transition' })
  })

  it('waits for an office closure edit before it locks the case', async () => {
    const ref = await openedPurposeCase(handle.db, 'enforcement_case', '2027-01-05')
    const staff = await staffActor(handle.db, 'admin')
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      handle.db.transaction((t) =>
        moveCase(
          t,
          staff,
          { case: ref, purpose: 'resolve', outcome: 'other' },
          signal,
          at('2027-01-06'),
        ),
      ),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
