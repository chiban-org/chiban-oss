import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'
import { disqualifiedOn, recordDisqualification, withdrawDisqualification } from './store'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: PermitWorld
let ref: CaseRef
let official: string
let inspector: Actor

const record = (userId: string, ground: string, on: string, as: Actor = world.staff) =>
  handle.db.transaction((tx) =>
    recordDisqualification(
      tx,
      as,
      { case: ref, userId, ground, kind: 'recused', recordedOn: d(on) },
      signal,
    ),
  )

function idOf(result: Awaited<ReturnType<typeof record>>): string {
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, `not recorded: ${result.error}`)
  return result.value.id
}

const withdraw = (id: string, on: string) =>
  handle.db.transaction((tx: Tx) => withdrawDisqualification(tx, world.staff, id, d(on), signal))

async function caseRowIsFree(): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${ref.id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  ref = { kind: 'application', id: (await makeApplication(handle.db, world)).applicationId }
  official = (await staffActor(handle.db, 'reviewer')).userId
  inspector = await staffActor(handle.db, 'inspector')
})
afterEach(async () => {
  await handle.drop()
})

describe('case disqualifications', () => {
  it('lists a disqualification from its day until it is withdrawn', async () => {
    const recorded = await record(official, 'Owns an abutting lot', '2027-04-01')
    expect(await disqualifiedOn(handle.db, ref, d('2027-03-31'))).toEqual([])
    expect(await disqualifiedOn(handle.db, ref, d('2027-04-02'))).toEqual([
      { userId: official, ground: 'Owns an abutting lot' },
    ])
    await withdraw(idOf(recorded), '2027-04-05')
    expect(await disqualifiedOn(handle.db, ref, d('2027-04-06'))).toEqual([])
  })

  it('refuses a second open disqualification of one person', async () => {
    await record(official, 'Owns an abutting lot', '2027-04-01')
    expect(await record(official, 'Related to the applicant', '2027-04-02')).toEqual(
      err('already_disqualified'),
    )
  })

  it('refuses a user without application.manage', async () =>
    expect(await record(official, 'Owns an abutting lot', '2027-04-01', inspector)).toEqual(
      err('forbidden'),
    ))

  it('waits for an office closure edit before it locks the case', async () => {
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = record(official, 'Owns an abutting lot', '2027-04-01')
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree()
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for an office closure edit before a withdrawal locks the case', async () => {
    const recorded = await record(official, 'Owns an abutting lot', '2027-04-01')
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = withdraw(idOf(recorded), '2027-04-05')
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree()
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
