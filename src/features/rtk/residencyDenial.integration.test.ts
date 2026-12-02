import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import { denyRequest } from '@/features/rtk/denial'
import { logRequest } from '@/features/rtk/requests'
import { residencyDenialAllowed } from '@/features/rtk/residency'
import { setResidencyStatementRequired } from '@/features/rtk/residencySetting'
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
let admin: Actor

beforeEach(async () => {
  setActivePackForTest(XX_RESIDENCY)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  await seedParcelWorld(handle.db)
  custodian = await staffActor(handle.db, 'records_custodian')
  admin = await staffActor(handle.db, 'admin')
})
afterEach(async () => {
  await handle.drop()
  setActivePackForTest(null)
})

async function request(residencyCategory?: string): Promise<string> {
  const logged = await logRequest(
    handle.db,
    custodian,
    {
      receivedOn: d('2027-07-02'),
      receivedVia: 'mail',
      description: 'Minutes of the drainage meetings',
      ...(residencyCategory === undefined ? {} : { residencyCategory }),
    },
    signal,
    NOW,
  )
  if (!logged.ok) throw new Error(logged.error)
  return logged.value.requestId
}

const respond = (requestId: string, extra: Record<string, unknown>) =>
  recordFirstResponse(
    handle.db,
    store,
    custodian,
    { requestId, kind: 'denied', respondedOn: d('2027-07-07'), ...extra } as never,
    signal,
    NOW,
  )

async function denialAfterTimeStatement(requestId: string) {
  const stated = await recordFirstResponse(
    handle.db,
    store,
    custodian,
    {
      requestId,
      kind: 'time_statement',
      respondedOn: d('2027-07-07'),
      timeStatement: {
        statedDate: d('2027-07-30'),
        delayReason: 'Review is needed.',
        costEstimate: [],
        inspectionPlace: 'Town office',
        inspectionTime: '9 to 4',
      },
    },
    signal,
    NOW,
  )
  if (!stated.ok) throw new Error(stated.error)
  return await denyRequest(
    { db: handle.db, store, actor: custodian, signal, now: NOW },
    { requestId, deniedOn: d('2027-07-10'), denialReason: 'not_a_resident' },
  )
}

const letterText = async (requestId: string) =>
  (await pdfWording(await buildResponseLetter(handle.db, requestId, signal, { now: NOW }))).replace(
    /\s+/g,
    ' ',
  )

describe('the not-a-resident denial', () => {
  it('denies a request with no statement when the town requires one, citing the rule', async () => {
    await setResidencyStatementRequired(handle.db, admin, true, signal)
    const noStatement = await request()
    expect((await respond(noStatement, { denialReason: 'not_a_resident' })).ok).toBe(true)
    expect(await letterText(noStatement)).toContain(
      'did not state that the requester is a resident (Vellmora Records Act 8)',
    )
  })

  it('denies a request that chose none of these whether or not the town requires a statement', async () => {
    const none = await request('none')
    expect((await respond(none, { denialReason: 'not_a_resident' })).ok).toBe(true)
  })

  it('refuses a residency denial for no statement when the town does not require one', async () => {
    const noStatement = await request()
    expect(await respond(noStatement, { denialReason: 'not_a_resident' })).toEqual(
      err('residency_denial_unavailable'),
    )
  })

  it('refuses a residency denial for no statement on a request received before the town required one', async () => {
    const noStatement = await request()
    await setResidencyStatementRequired(handle.db, admin, true, signal)
    expect(await respond(noStatement, { denialReason: 'not_a_resident' })).toEqual(
      err('residency_denial_unavailable'),
    )
    expect(await denialAfterTimeStatement(noStatement)).toEqual(err('residency_denial_unavailable'))
  })

  it('still allows the denial for no statement after the town stops requiring one', async () => {
    await setResidencyStatementRequired(handle.db, admin, true, signal)
    const noStatement = await request()
    await setResidencyStatementRequired(handle.db, admin, false, signal)
    expect((await denialAfterTimeStatement(noStatement)).ok).toBe(true)
  })

  it('refuses a residency denial for a stated category, including news-gathering', async () => {
    await setResidencyStatementRequired(handle.db, admin, true, signal)
    for (const category of ['resident', 'news_gathering']) {
      expect(await respond(await request(category), { denialReason: 'not_a_resident' })).toEqual(
        err('residency_denial_unavailable'),
      )
    }
  })

  it('still needs a withholding for a denial without the residency reason', async () => {
    await setResidencyStatementRequired(handle.db, admin, true, signal)
    expect(await respond(await request(), {})).toEqual(err('withholding_required'))
  })

  it('applies the same rule when denying after a time statement', async () => {
    const none = await request('none')
    const stated = await recordFirstResponse(
      handle.db,
      store,
      custodian,
      {
        requestId: none,
        kind: 'time_statement',
        respondedOn: d('2027-07-07'),
        timeStatement: {
          statedDate: d('2027-07-30'),
          delayReason: 'Review is needed.',
          costEstimate: [],
          inspectionPlace: 'Town office',
          inspectionTime: '9 to 4',
        },
      },
      signal,
      NOW,
    )
    expect(stated.ok).toBe(true)
    const context = { db: handle.db, store, actor: custodian, signal, now: NOW }
    expect(await denyRequest(context, { requestId: none, deniedOn: d('2027-07-10') })).toEqual(
      err('withholding_required'),
    )
    expect(
      (
        await denyRequest(context, {
          requestId: none,
          deniedOn: d('2027-07-10'),
          denialReason: 'not_a_resident',
        })
      ).ok,
    ).toBe(true)
  })

  it('allows the denial only for no statement under a requiring town, or none of these', () => {
    const allowed = (residencyCategory: string | null, residencyStatementRequired: boolean) =>
      residencyDenialAllowed({ residencyCategory, residencyStatementRequired })
    expect(allowed(null, true)).toBe(true)
    expect(allowed(null, false)).toBe(false)
    expect(allowed('none', false)).toBe(true)
    expect(allowed('news_gathering', true)).toBe(false)
  })

  it('cites KRS 61.872(2)(a) on the Kentucky denial letter', async () => {
    setActivePackForTest(packById('ky'))
    const none = await request('none')
    expect((await respond(none, { denialReason: 'not_a_resident' })).ok).toBe(true)
    expect(await letterText(none)).toContain(
      'did not state that the requester is a resident (KRS 61.872(2)(a))',
    )
  })
})
