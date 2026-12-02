import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { rtkTimeStatements } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import { logRequest } from '@/features/rtk/requests'
import { buildResponseLetter } from '@/features/rtk/responseLetter'
import { recordFirstResponse } from '@/features/rtk/responses'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_RESIDENCY } from '@/test/packs/xx/residency'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import { pdfWording } from '@/test/pdfWording'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const NOW = new Date('2027-07-14T15:00:00Z')
let handle: TestDb
let store: ObjectStore
let custodian: Actor

beforeEach(async () => {
  setActivePackForTest(XX_RESIDENCY)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  await seedParcelWorld(handle.db)
  custodian = await staffActor(handle.db, 'records_custodian')
})
afterEach(async () => {
  await handle.drop()
  setActivePackForTest(null)
})

async function requestId(): Promise<string> {
  const logged = await logRequest(
    handle.db,
    custodian,
    { receivedOn: d('2027-07-02'), receivedVia: 'mail', description: 'Drainage minutes' },
    signal,
    NOW,
  )
  if (!logged.ok) throw new Error(logged.error)
  return logged.value.requestId
}

const FULL = { inspectionPlace: 'Town office, records room', inspectionTime: '9 a.m. to 4 p.m.' }

const statement = async (id: string, inspection: Partial<typeof FULL>) =>
  await recordFirstResponse(
    handle.db,
    store,
    custodian,
    {
      requestId: id,
      kind: 'time_statement',
      respondedOn: d('2027-07-07'),
      timeStatement: {
        statedDate: d('2027-07-30'),
        delayReason: 'The records are in storage.',
        costEstimate: [],
        ...inspection,
      },
    },
    signal,
    NOW,
  )

describe('the place and time of inspection on a delay statement', () => {
  it('asks for the place and time where the pack requires them', async () => {
    const id = await requestId()
    expect(await statement(id, { inspectionTime: FULL.inspectionTime })).toEqual(
      err('inspection_details_required'),
    )
    expect(await statement(id, { inspectionPlace: FULL.inspectionPlace })).toEqual(
      err('inspection_details_required'),
    )
    expect((await statement(id, FULL)).ok).toBe(true)
    const text = (
      await pdfWording(await buildResponseLetter(handle.db, id, signal, { now: NOW }))
    ).replace(/\s+/g, ' ')
    expect(text).toContain('Place of inspection Town office, records room')
    expect(text).toContain('Time of inspection 9 a.m. to 4 p.m.')
  })

  it('stores nothing and prints nothing when the pack has no delay inspection field', async () => {
    setActivePackForTest(packById('nh'))
    const id = await requestId()
    expect((await statement(id, FULL)).ok).toBe(true)
    const [row] = await handle.db
      .select()
      .from(rtkTimeStatements)
      .where(eq(rtkTimeStatements.requestId, id))
    expect(row?.inspectionPlace).toBeNull()
    expect(row?.inspectionTime).toBeNull()
    const text = await pdfWording(await buildResponseLetter(handle.db, id, signal, { now: NOW }))
    expect(text).not.toContain('Place of inspection')
    expect(text).not.toContain('Time of inspection')
  })
})
