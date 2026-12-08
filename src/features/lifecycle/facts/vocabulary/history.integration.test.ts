import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { listRecipient } from '@/features/enforcement/service'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { must } from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import { issuedXxOrder, noticedCase } from '@/test/orderFixtures'
import {
  ANY_ON_PARCEL,
  DISTURBED_AREA,
  DISTURBED_OVER_LIMIT,
  FREQUENT_REQUESTER,
  OPEN_ON_PARCEL,
  PRIOR_ORDER_TO_AN_OWNER,
  REPEAT_RESPONDENT,
  SPLIT_NEXT_DOOR,
  XX_HISTORY_PACK,
} from '@/test/packs/xx/vocabulary/otherCasesHistory'
import {
  citationIssuedOn,
  type RespondentWorld,
  requestReceivedOn,
  respondentWorld,
} from '@/test/packs/xx/vocabulary/otherCasesHistoryRecords'
import {
  applicationsOn,
  holdsOn,
  squareParcel,
} from '@/test/packs/xx/vocabulary/otherCasesHistoryWorld'

const ON_MOVE = { moveOn: '2027-02-15', now: at('2027-03-10') }
const PARCEL_BAR = 'Not yet: no other application cases on the same parcel that are open.'
const ROBIN = { name: 'Robin Renter', address: '14 Birch Lane, Vellmora' }

let handle: TestDb

beforeAll(() => {
  setActivePackForTest(XX_HISTORY_PACK)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  await handle.drop()
})

describe('history and sum facts over applications (Vellmora Permit Act 41)', () => {
  let world: AppLifecycleWorld
  let apps: ReturnType<typeof applicationsOn>
  let parcel: string

  beforeEach(async () => {
    world = await setupAppLifecycleWorld(handle.db, XX_HISTORY_PACK)
    apps = applicationsOn(handle.db, world)
    parcel = await squareParcel(handle.db, 0)
  })

  const holds = (ref: Parameters<typeof holdsOn>[1], cond: Parameters<typeof holdsOn>[2]) =>
    holdsOn(handle.db, ref, cond, ON_MOVE)

  it('never counts the case itself, a draft or a case whose entering move was superseded', async () => {
    const subject = await apps.reviewed(parcel)
    await apps.draft(parcel)
    const struck = await apps.reviewed(parcel)
    expect(await apps.onPanel(struck, 'strike_completion')).toMatchObject({ ok: true })
    expect(await holds(subject, ANY_ON_PARCEL)).toBe(false)
    await apps.reviewed(parcel)
    expect(await holds(subject, ANY_ON_PARCEL)).toBe(true)
  })

  it('counts another open application on the parcel, and not once it is closed', async () => {
    const subject = await apps.reviewed(parcel)
    const other = await apps.reviewed(parcel)
    expect(await holds(subject, OPEN_ON_PARCEL)).toBe(true)
    expect(await apps.onPanel(subject, 'start_work')).toEqual({ ok: false, error: PARCEL_BAR })
    await apps.deny(other, '2027-02-01')
    expect(await holds(subject, OPEN_ON_PARCEL)).toBe(false)
    expect(await apps.onPanel(subject, 'start_work')).toMatchObject({ ok: true })
  })

  it('counts a split approved on an adjacent parcel and not one two parcels away', async () => {
    const subject = await apps.reviewed(parcel)
    const far = await apps.reviewed(await squareParcel(handle.db, 2))
    expect(await apps.onPanel(far, 'approve_split', {}, '2027-02-01')).toMatchObject({ ok: true })
    expect(await holds(subject, SPLIT_NEXT_DOOR)).toBe(false)
    const near = await apps.reviewed(await squareParcel(handle.db, 1))
    expect(await apps.onPanel(near, 'approve_split', {}, '2027-02-01')).toMatchObject({ ok: true })
    expect(await holds(subject, SPLIT_NEXT_DOOR)).toBe(true)
  })

  it('sums a quantity recorded on other cases on the parcel', async () => {
    const subject = await apps.reviewed(parcel)
    const first = await apps.reviewed(parcel)
    const second = await apps.reviewed(parcel)
    const area = (n: string) => ({ [DISTURBED_AREA]: n })
    expect(await apps.onPanel(first, 'record_disturbance', area('3000'))).toMatchObject({
      ok: true,
    })
    expect(await holds(subject, DISTURBED_OVER_LIMIT)).toBe(false)
    expect(await apps.onPanel(second, 'record_disturbance', area('2500'))).toMatchObject({
      ok: true,
    })
    expect(await holds(subject, DISTURBED_OVER_LIMIT)).toBe(true)
  })
})

describe('history by respondent (Vellmora Code Act 8)', () => {
  let world: RespondentWorld
  let store: ObjectStore

  beforeEach(async () => {
    world = await respondentWorld(handle.db)
    store = (await makeTestStore()).store
  })

  it('counts a citation to the same respondent within twelve months of a back-dated move', async () => {
    await citationIssuedOn(handle.db, store, world, { ...ROBIN, on: '2026-03-02' })
    const subject = await citationIssuedOn(handle.db, store, world, { ...ROBIN, on: '2027-02-15' })
    expect(await holdsOn(handle.db, subject, REPEAT_RESPONDENT, ON_MOVE)).toBe(true)
  })

  it('does not count a citation issued more than twelve months before the move', async () => {
    await citationIssuedOn(handle.db, store, world, { ...ROBIN, on: '2026-02-10' })
    const subject = await citationIssuedOn(handle.db, store, world, { ...ROBIN, on: '2027-02-15' })
    expect(await holdsOn(handle.db, subject, REPEAT_RESPONDENT, ON_MOVE)).toBe(false)
  })
})

describe('history by respondent over orders with two record owners', () => {
  it("counts a prior order to either owner on the order's list", async () => {
    const world = await respondentWorld(handle.db)
    const orders = { db: handle.db, store: (await makeTestStore()).store, officer: world.staff }
    const owner = async (order: CaseRef, name: string) =>
      must(
        await listRecipient(
          handle.db,
          world.staff,
          {
            orderId: order.id,
            role: 'record_owner',
            name,
            address: ROBIN.address,
            source: 'Town records',
          },
          new AbortController().signal,
        ),
        name,
      )
    const prior = await issuedXxOrder(orders, await noticedCase(orders, '2026-11-02'), '2026-11-09')
    await owner(prior, 'Sam Coowner')
    const subject = await issuedXxOrder(
      orders,
      await noticedCase(orders, '2027-02-01'),
      '2027-02-08',
    )
    await owner(subject, 'Pat Owner')
    await owner(subject, 'Sam Coowner')
    expect(await holdsOn(handle.db, subject, PRIOR_ORDER_TO_AN_OWNER, ON_MOVE)).toBe(true)
  })
})

describe('history by requester (Vellmora Records Act 5)', () => {
  it('counts three requests from the same requester in the last six months', async () => {
    const world = await respondentWorld(handle.db)
    const on = (day: string, contact: string) =>
      requestReceivedOn(handle.db, world.staff, { on: day, contact })
    await on('2026-07-01', 'jordan@example.test')
    await on('2026-09-20', ' Jordan@Example.test')
    const subject = await on('2027-02-12', 'jordan@example.test')
    await on('2026-12-01', 'someone@example.test')
    expect(await holdsOn(handle.db, subject, FREQUENT_REQUESTER, ON_MOVE)).toBe(false)
    await on('2026-11-30', 'JORDAN@example.test ')
    expect(await holdsOn(handle.db, subject, FREQUENT_REQUESTER, ON_MOVE)).toBe(false)
    await on('2027-01-05', 'jordan@example.test')
    expect(await holdsOn(handle.db, subject, FREQUENT_REQUESTER, ON_MOVE)).toBe(true)
  })
})
