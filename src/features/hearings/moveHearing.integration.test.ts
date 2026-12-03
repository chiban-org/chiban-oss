import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hearings, legislativeHearings } from '@/db/schema'
import { continueHearing } from '@/features/hearings/continuations'
import { moveHearing } from '@/features/hearings/moveHearing'
import {
  moveLegislativeHearing,
  scheduleLegislativeHearing,
} from '@/features/mapAmendments/legislativeHearing'
import { type NoticeStatusItem, noticeStatus } from '@/features/notices/noticeStatus'
import type { ProofMethod } from '@/features/notices/proofMethods'
import { recordProof } from '@/features/notices/proofs'
import { setActivePackForTest } from '@/features/packs/registry'
import { scheduleMeetings } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  applicationDocument,
  at,
  completedMapAmendment,
  heldCommissionHearing,
  landBoardMeeting,
  recommend,
  scheduledCommissionHearing,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const PUBLICATION = 'xx.ma.notice.publication'
const SIGN = 'xx.ma.notice.posting'
const MAIL = 'xx.ma.notice.mail'
let handle: TestDb
let world: MapAmendmentWorld
let app: string
let hearingId: string
let meeting0421: string

async function setOf(id: string): Promise<string> {
  const [row] = await handle.db.select().from(hearings).where(eq(hearings.id, id))
  return row?.noticeSetId ?? ''
}

async function hearingNoticeStatus(id: string) {
  return await noticeStatus(handle.db, await setOf(id), signal)
}

function itemFor(status: { items: NoticeStatusItem[] }, key: string): NoticeStatusItem {
  const item = status.items.find((i) => i.requirementKey === key)
  if (item === undefined) throw new Error(`no item ${key}`)
  return item
}

async function dues(id: string) {
  const status = await hearingNoticeStatus(id)
  return {
    publication: itemFor(status, PUBLICATION).dueOn,
    sign: itemFor(status, SIGN).dueOn,
    mail: itemFor(status, MAIL).dueOn,
  }
}

async function prove(setId: string, key: string, method: ProofMethod, effectiveOn: string) {
  const status = await noticeStatus(handle.db, setId, signal)
  return await recordProof(
    handle.db,
    world.staff,
    {
      itemIds: status.items.filter((i) => i.requirementKey === key).map((i) => i.itemId),
      method,
      reference: null,
      effectiveOn: d(effectiveOn),
      documentId: await applicationDocument(handle.db, app, 'Proof'),
    },
    signal,
    at('2027-04-20'),
  )
}

async function proveHearing(key: string, method: ProofMethod, effectiveOn: string) {
  const proved = await prove(await setOf(hearingId), key, method, effectiveOn)
  if (!proved.ok) throw new Error(JSON.stringify(proved.error))
}

function move() {
  return moveHearing(handle.db, world.staff, { hearingId, toMeetingId: meeting0421 }, signal)
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  await scheduleMeetings(handle.db, world.staff, 'planning', ['2027-04-07', '2027-04-21'])
  meeting0421 = await landBoardMeeting(handle.db, '2027-04-21')
  app = await completedMapAmendment(handle.db, world)
  hearingId = (await scheduledCommissionHearing(handle.db, world, app, '2027-04-07')).hearingId
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('moving a map amendment hearing after notices went out', () => {
  it('re-derives the sign, mail and publication dates from the new date', async () => {
    expect((await move()).ok).toBe(true)
    expect(await dues(hearingId)).toEqual({
      publication: '2027-04-14',
      sign: '2027-04-07',
      mail: '2027-04-07',
    })
  })

  it('shows a carried publication proof more than 21 days before the new date as defective', async () => {
    await proveHearing(PUBLICATION, 'newspaper_publication', '2027-03-29')
    expect(itemFor(await hearingNoticeStatus(hearingId), PUBLICATION).state).toBe('proved_on_time')
    await move()
    const status = await hearingNoticeStatus(hearingId)
    expect(status.properlyNoticed).toBe(false)
    expect(itemFor(status, PUBLICATION).state).toBe('proved_too_early')
  })

  it('asks again for the sign continuity attestation', async () => {
    await proveHearing(SIGN, 'sign_posting', '2027-03-24')
    await move()
    expect(itemFor(await hearingNoticeStatus(hearingId), SIGN).proof).toMatchObject({
      effectiveOn: '2027-03-24',
      continuityAttestedOn: null,
    })
  })

  it('carries the proofs of an announced continuation when it moves', async () => {
    await proveHearing(SIGN, 'sign_posting', '2027-03-24')
    const continued = await continueHearing(
      handle.db,
      world.staff,
      {
        hearingId,
        toMeetingId: meeting0421,
        announcedAtMeeting: true,
        announcedDetails: 'Continued to April 21 at 7 pm in the town hall.',
      },
      signal,
    )
    if (!continued.ok) throw new Error(JSON.stringify(continued.error))
    await scheduleMeetings(handle.db, world.staff, 'planning', ['2027-05-05'])
    const moved = await moveHearing(
      handle.db,
      world.staff,
      {
        hearingId: continued.value.hearingId,
        toMeetingId: await landBoardMeeting(handle.db, '2027-05-05'),
      },
      signal,
    )
    if (!moved.ok) throw new Error(JSON.stringify(moved.error))
    expect(itemFor(await hearingNoticeStatus(continued.value.hearingId), SIGN).proof).toMatchObject(
      {
        effectiveOn: '2027-03-24',
        continuityAttestedOn: null,
      },
    )
  })

  it('refuses first-class mail where the rule asks for a certificate of mailing', async () => {
    const refused = await prove(await setOf(hearingId), MAIL, 'first_class_mail', '2027-03-20')
    expect(refused.ok ? null : refused.error).toEqual({ methodNotAllowed: ['First class mail'] })
  })

  it('carries proofs to a moved council hearing', async () => {
    const other = await completedMapAmendment(handle.db, world)
    const { hearingId: commission } = await heldCommissionHearing(handle.db, world, other)
    await recommend(handle.db, world, other, commission)
    await transmit(handle.db, world, other)
    const council = await scheduleLegislativeHearing(
      handle.db,
      world.staff,
      {
        applicationId: other,
        hearingOn: d('2027-05-06'),
        startsAtMinute: 1110,
        location: 'Council Chamber',
      },
      signal,
    )
    if (!council.ok) throw new Error(JSON.stringify(council.error))
    app = other
    const proved = await prove(
      council.value.noticeSetId,
      'xx.ma.notice.council_mail',
      'certificate_of_mailing',
      '2027-04-15',
    )
    expect(proved.ok).toBe(true)
    const moved = await moveLegislativeHearing(
      handle.db,
      world.staff,
      {
        legislativeHearingId: council.value.legislativeHearingId,
        hearingOn: d('2027-05-20'),
        startsAtMinute: 1110,
        location: 'Council Chamber',
      },
      signal,
    )
    if (!moved.ok) throw new Error(JSON.stringify(moved.error))
    const status = await noticeStatus(handle.db, moved.value.noticeSetId, signal)
    expect(itemFor(status, 'xx.ma.notice.council_mail').proof).toMatchObject({
      effectiveOn: '2027-04-15',
    })
    const [old] = await handle.db
      .select()
      .from(legislativeHearings)
      .where(eq(legislativeHearings.id, council.value.legislativeHearingId))
    expect(old?.status).toBe('moved')
  })
})
