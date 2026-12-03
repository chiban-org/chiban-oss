import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applicationParcels, hearings, parcels } from '@/db/schema'
import { activeBoards } from '@/features/boards/townBoards'
import { demoBoardSettings } from '@/features/demo/demoBoardNotices'
import { markHearingHeld, markProperlyNoticed, scheduleHearing } from '@/features/hearings/hearings'
import { loadHearingView } from '@/features/hearings/views'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { recordProof } from '@/features/notices/proofs'
import { attestSignContinuity } from '@/features/notices/signContinuity'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, boardIdSql, setupBoardWorld } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { METHOD_FOR_CHANNEL, proofDocument } from '@/test/noticeFixtures'
import { xxSignNoticePack } from '@/test/packs/xx/signNotice'
import { drawAndIssueList, submitXxVariance } from '@/test/xxVarianceList'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
const pack = xxSignNoticePack()
const HEARING = '2027-04-18'
const NOW = new Date('2027-04-21T16:00:00Z')
let handle: TestDb
let world: BoardWorld
let applicationId = ''
let hearingId = ''
let setId = ''

beforeAll(() => {
  setActivePackForTest(pack)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    zbaMeetings: [HEARING],
    pack,
    classificationKey: 'xx.board_variance',
  })
  applicationId = await submitXxVariance(handle.db, world)
  const [link] = await handle.db
    .select({ parcelId: applicationParcels.parcelId })
    .from(applicationParcels)
    .where(eq(applicationParcels.applicationId, applicationId))
  await handle.db
    .update(parcels)
    .set({ siteAddress: '14 Birch Lane' })
    .where(eq(parcels.id, link?.parcelId ?? ''))
  const settings = demoBoardSettings(await activeBoards(handle.db))
  await saveAndPublish(handle.db, world.admin, 'board_settings', 'default', {
    ...settings,
    abutters: {
      ...settings.abutters,
      projectionEnabled: true,
      layersConfirmedBy: 'Land Use Technician',
      layersConfirmedOn: '2027-02-01',
    },
  })
  expect((await drawAndIssueList(handle.db, world, applicationId)).ok).toBe(true)
  const [meeting] = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq: same }) =>
      and(same(m.meetingDate, HEARING), same(m.boardId, boardIdSql('zba'))),
  })
  const scheduled = await scheduleHearing(
    handle.db,
    world.staff,
    { applicationId, meetingId: meeting?.id ?? '', kind: 'public_hearing' },
    signal,
  )
  if (!scheduled.ok) throw new Error(JSON.stringify(scheduled.error))
  hearingId = scheduled.value.hearingId
  const [row] = await handle.db.select().from(hearings).where(eq(hearings.id, hearingId))
  setId = row?.noticeSetId ?? ''
  await proveAll()
})
afterEach(async () => {
  await handle.drop()
})

async function proveAll() {
  const status = await noticeStatus(handle.db, setId, signal)
  for (const item of status.items) {
    const method =
      item.channel === 'on_property_sign' ? 'sign_posting' : METHOD_FOR_CHANNEL[item.channel]
    if (method === undefined) throw new Error(item.channel)
    const proved = await recordProof(
      handle.db,
      world.staff,
      {
        itemIds: [item.itemId],
        method,
        reference: null,
        effectiveOn: '2027-04-01' as CivilDate,
        documentId: await proofDocument(handle.db, world, applicationId),
      },
      signal,
      new Date('2027-04-10T16:00:00Z'),
    )
    if (!proved.ok) throw new Error(JSON.stringify(proved.error))
  }
}

async function signProofId() {
  const status = await noticeStatus(handle.db, setId, signal)
  return status.items.find((i) => i.channel === 'on_property_sign')?.proof?.proofId ?? ''
}

async function attest(attestedOn: string) {
  return await attestSignContinuity(
    handle.db,
    world.staff,
    { proofId: await signProofId(), attestedOn: attestedOn as CivilDate },
    signal,
    NOW,
  )
}

async function holdOn(heldOn: string) {
  expect((await markProperlyNoticed(handle.db, world.staff, hearingId, signal, NOW)).ok).toBe(true)
  const held = await markHearingHeld(
    handle.db,
    world.staff,
    { hearingId, heldOn: heldOn as CivilDate },
    signal,
    NOW,
  )
  expect(held.ok).toBe(true)
}

describe('sign continuity against the hearing that took place', () => {
  it('refuses a date before the day the hearing was actually held', async () => {
    await holdOn('2027-04-20')
    expect(await attest('2027-04-18')).toEqual(err('before_hearing'))
    expect(await attest('2027-04-20')).toEqual(ok(undefined))
  })

  it('refuses an attestation for a cancelled hearing', async () => {
    await handle.db.update(hearings).set({ status: 'cancelled' }).where(eq(hearings.id, hearingId))
    expect(await attest('2027-04-18')).toEqual(err('hearing_not_held'))
  })

  it('refuses an attestation before the hearing is recorded as held', async () => {
    expect(await attest('2027-04-18')).toEqual(err('hearing_not_held'))
  })

  it('offers sign posting and asks for the attestation on the hearing page only once held', async () => {
    const scheduled = await loadHearingView(handle.db, world.staff, hearingId, signal)
    expect(scheduled?.proofMethods.at(-1)).toBe('sign_posting')
    expect(scheduled?.signAttestations).toEqual([])
    await holdOn('2027-04-20')
    const held = await loadHearingView(handle.db, world.staff, hearingId, signal)
    expect(held?.signAttestations.map((s) => s.proofId)).toEqual([await signProofId()])
  })
})
