import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { denyRequest } from '@/features/rtk/denial'
import { logRequest } from '@/features/rtk/requests'
import { recordFirstResponse } from '@/features/rtk/responses'
import { recordWithholding } from '@/features/rtk/withholdings'
import type { ObjectStore } from '@/features/storage/objectStore'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (on: string) => new Date(`${on}T16:00:00Z`)
let handle: TestDb
let store: ObjectStore
let custodian: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  await seedParcelWorld(handle.db)
  custodian = await staffActor(handle.db, 'records_custodian')
})
afterEach(async () => {
  await handle.drop()
})

async function awaitingDecision(): Promise<string> {
  const logged = await logRequest(
    handle.db,
    custodian,
    { receivedOn: d('2026-11-02'), receivedVia: 'email', description: 'Minutes' },
    signal,
    at('2026-11-02'),
  )
  if (!logged.ok) throw new Error(logged.error)
  const requestId = logged.value.requestId
  await recordFirstResponse(
    handle.db,
    store,
    custodian,
    {
      requestId,
      kind: 'time_statement',
      respondedOn: d('2026-11-03'),
      timeStatement: { statedDate: d('2026-11-20'), delayReason: 'Archive.', costEstimate: [] },
    },
    signal,
    at('2026-11-03'),
  )
  await recordWithholding(
    handle.db,
    custodian,
    {
      requestId,
      scope: 'withheld_in_full',
      recordDescription: 'Email from the town attorney',
      exemptionKey: 'nh.rtk.91a5.xii',
      explanation: 'The email seeks legal advice from counsel.',
    },
    signal,
  )
  return requestId
}

it('waits for an office closure edit before it records a denial', async () => {
  const requestId = await awaitingDecision()
  const race = await closureLockFirst(handle.db, { kind: 'records_request', id: requestId }, () =>
    denyRequest(
      { db: handle.db, store, actor: custodian, signal, now: at('2026-11-10') },
      { requestId, deniedOn: d('2026-11-10') },
    ),
  )
  expect(race.result).toMatchObject({ ok: true })
  expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
})
