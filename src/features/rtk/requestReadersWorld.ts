import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { closeRequest, logRequest } from '@/features/rtk/requests'
import { recordFirstResponse } from '@/features/rtk/responses'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeUser } from '@/test/factories'
import { makeTestStore } from '@/test/objectStore'
import { ACKNOWLEDGING_PACK } from '@/test/packs/acknowledgingPack'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (on: string) => new Date(`${on}T16:00:00Z`)
export const READERS_TODAY = d('2026-11-12')
const CONTACT = 'rowan.ashby@example.test'

export interface ReadersWorld {
  handle: TestDb
  store: ObjectStore
  custodian: Actor
  requester: Actor
}

export async function makeReadersWorld(): Promise<ReadersWorld> {
  setActivePackForTest(ACKNOWLEDGING_PACK)
  const handle = await makeTestDb()
  const store = (await makeTestStore()).store
  await seedParcelWorld(handle.db)
  const custodian = await staffActor(handle.db, 'records_custodian')
  const id = await makeUser(handle.db, { role: 'applicant', email: CONTACT })
  return {
    handle,
    store,
    custodian,
    requester: { userId: id, kind: 'public', roles: ['applicant'] },
  }
}

async function logOn(w: ReadersWorld, receivedOn: string, description: string): Promise<string> {
  const logged = await logRequest(
    w.handle.db,
    w.custodian,
    {
      receivedOn: d(receivedOn),
      receivedVia: 'email',
      requesterName: 'Rowan Ashby',
      requesterContact: CONTACT,
      description,
    },
    signal,
    at(receivedOn),
  )
  if (!logged.ok) throw new AppError(ErrorIds.DB_INVARIANT, logged.error)
  return logged.value.requestId
}

type Fields = Omit<Parameters<typeof recordFirstResponse>[3], 'requestId' | 'respondedOn'>

async function respond(
  w: ReadersWorld,
  requestId: string,
  on: string,
  fields: Fields,
): Promise<void> {
  const done = await recordFirstResponse(
    w.handle.db,
    w.store,
    w.custodian,
    { requestId, respondedOn: d(on), ...fields },
    signal,
    at(on),
  )
  if (!done.ok) throw new AppError(ErrorIds.DB_INVARIANT, done.error)
}

async function closeAs(w: ReadersWorld, requestId: string, to: 'closed' | 'withdrawn', on: string) {
  const done = await closeRequest(
    w.handle.db,
    w.custodian,
    { requestId, to, expectedRowVersion: 1, withdrawalNote: 'Found elsewhere' },
    signal,
    at(on),
  )
  if (!done.ok) throw new AppError(ErrorIds.DB_INVARIANT, done.error)
}

export async function sixRequests(w: ReadersWorld): Promise<void> {
  await logOn(w, '2026-10-30', 'Minutes of the drainage meetings')
  const stated = await logOn(w, '2026-11-02', 'Road crew work orders')
  await respond(w, stated, '2026-11-06', {
    kind: 'time_statement',
    timeStatement: { statedDate: d('2026-11-30'), delayReason: 'Archive.', costEstimate: [] },
  })
  const late = await logOn(w, '2026-11-07', 'Cemetery lot deeds')
  await respond(w, late, '2026-11-10', {
    kind: 'website_reference',
    websiteUrl: 'https://records.example.org/cemetery',
  })
  const acknowledged = await logOn(w, '2026-11-09', 'Snow plow contracts')
  await respond(w, acknowledged, '2026-11-10', { kind: 'acknowledged' })
  await closeAs(w, await logOn(w, '2026-11-02', 'Old petition'), 'closed', '2026-11-04')
  await closeAs(w, await logOn(w, '2026-11-03', 'Survey notes'), 'withdrawn', '2026-11-05')
}
