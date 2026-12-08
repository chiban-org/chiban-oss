import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { attachComplaint } from '@/features/enforcement/complaintAttach'
import { recordComplaint } from '@/features/enforcement/complaints'
import { recordCounselOutcome, referToCounsel } from '@/features/enforcement/counsel'
import { applyCureProcedure } from '@/features/enforcement/cureProcedure'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { at } from '@/test/enforcementCaseFixtures'
import {
  type EnforcementWorld,
  issuedOrder,
  setupEnforcementWorld,
} from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: EnforcementWorld
let officer: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupEnforcementWorld(handle.db)
  officer = world.staff
})
afterEach(async () => {
  await handle.drop()
})

async function complaint(location: string) {
  const made = await recordComplaint(
    handle.db,
    officer,
    {
      channel: 'staff_entry',
      locationText: location,
      description: 'A trailer is parked on the lot.',
      name: 'Pat Neighbor',
    },
    signal,
    at('2027-02-01'),
  )
  if (!made.ok) throw new Error(made.error)
  return made.value
}

describe('enforcement case entry points and the office closure lock', () => {
  it('waits for an office closure edit before a counsel outcome locks the case', async () => {
    const { store } = await makeTestStore()
    const order = await issuedOrder(handle.db, store, world)
    const referred = await referToCounsel(
      handle.db,
      store,
      officer,
      {
        caseId: order.caseId,
        counselName: 'Attorney Rivera',
        purpose: 'motion_to_enforce',
        referredOn: '2027-07-20',
      },
      signal,
      at('2027-07-20'),
    )
    if (!referred.ok) throw new Error(referred.error)
    const ref: CaseRef = { kind: 'enforcement_case', id: order.caseId }
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      recordCounselOutcome(
        handle.db,
        officer,
        { referralId: referred.value.referralId, kind: 'settled', occurredOn: '2027-07-21' },
        signal,
        at('2027-07-21'),
      ),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for an office closure edit before a complaint moves onto a case', async () => {
    const target = await complaint('14 Birch Lane')
    const moved = await complaint('14 Birch Lane, rear')
    const ref: CaseRef = { kind: 'enforcement_case', id: target.caseId }
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      attachComplaint(
        handle.db,
        officer,
        { caseId: target.caseId, complaintId: moved.complaintId },
        signal,
        at('2027-02-02'),
      ),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for an office closure edit before a referral to counsel locks the case', async () => {
    const { store } = await makeTestStore()
    const order = await issuedOrder(handle.db, store, world)
    const ref: CaseRef = { kind: 'enforcement_case', id: order.caseId }
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      referToCounsel(
        handle.db,
        store,
        officer,
        {
          caseId: order.caseId,
          counselName: 'Attorney Rivera',
          purpose: 'motion_to_enforce',
          referredOn: '2027-07-20',
        },
        signal,
        at('2027-07-20'),
      ),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for an office closure edit before a cure procedure choice locks the case', async () => {
    const target = await complaint('14 Birch Lane')
    const ref: CaseRef = { kind: 'enforcement_case', id: target.caseId }
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      applyCureProcedure(handle.db, officer, { caseId: target.caseId, ruleKey: null }, signal),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
