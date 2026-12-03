import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { lateAppealWarning } from '@/features/applications/appealTimeliness'
import { recordDecision } from '@/features/decisions/recordDecision'
import type { FormBody } from '@/features/forms/formSchema'
import { markHearingHeld, markProperlyNoticed } from '@/features/hearings/hearings'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { recordProof } from '@/features/notices/proofs'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { FIXTURE_VOTES } from '@/test/hearingFixtures'
import {
  boardMeetingOn,
  filedOnParcel,
  hearingOn,
  larkhavenWorld,
} from '@/test/kyBoardOfAdjustmentFixtures'
import { clocksOf } from '@/test/maineSubdivisionFixtures'
import { proofDocument, proveEverything } from '@/test/noticeFixtures'
import { atSuiteTime, useSuiteClock } from '@/test/packSuite/clock'
import type { SuiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'
import '@/features/packs/registryAbutters'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const HEARING = d('2027-02-19')
let handle: TestDb
let world: SuiteWorld

useSuiteClock()
beforeEach(async () => {
  handle = await makeTestDb()
  world = await larkhavenWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function conditionalUseHearing() {
  const applicationId = await filedOnParcel(handle.db, world, {
    typeKey: 'CU',
    receivedOn: d('2027-01-20'),
    pva: '012-00-00-009.00',
    determinations: [
      { key: 'ky.residential_district', answer: 'within_or_abutting', supplierKey: null },
      { key: 'ky.adjoins_other_jurisdiction', answer: 'no', supplierKey: null },
    ],
  })
  atSuiteTime(d('2027-01-21'))
  const meetingId = await boardMeetingOn(handle.db, HEARING)
  return { applicationId, ...(await hearingOn(handle.db, world, applicationId, meetingId)) }
}

async function publicationProvedOn(applicationId: string, setId: string, on: CivilDate) {
  const status = await noticeStatus(handle.db, setId, signal)
  const item = status.items.find((i) => i.requirementKey === 'ky.boa.hearing_publication')
  if (item === undefined) throw new Error('no publication item')
  const proved = await recordProof(
    handle.db,
    world.staff,
    {
      itemIds: [item.itemId],
      method: 'newspaper_publication',
      reference: null,
      effectiveOn: on,
      documentId: await proofDocument(handle.db, world, applicationId),
    },
    signal,
    atSuiteTime(on),
  )
  if (!proved.ok) throw new Error(`proof: ${JSON.stringify(proved.error)}`)
  const after = await noticeStatus(handle.db, setId, signal)
  return after.items.find((i) => i.itemId === item.itemId)?.state
}

const APPEAL_FORM: Pick<FormBody, 'fields'> = {
  fields: [
    {
      key: 'notice_received_on',
      label: "Date you received notice of the official's action",
      type: 'date',
      required: true,
      fact: 'appealedDecisionDate',
    },
    { key: 'decided_on', label: 'Date of the decision', type: 'date', required: true },
  ] as FormBody['fields'],
}

describe('a Kentucky conditional use hearing', () => {
  it('mails the applicant, every touching owner and the administrative official 14 days ahead', async () => {
    const { noticeSetId } = await conditionalUseHearing()
    const status = await noticeStatus(handle.db, noticeSetId, signal)
    const mail = status.items.filter((i) => i.requirementKey === 'ky.cu.notice.mail')
    expect(mail).toHaveLength(5)
    expect(mail.map((i) => i.recipientName)).toEqual(
      expect.arrayContaining([
        'Administrative official',
        'Corriveth, Imre',
        'Ivescombe, Rowan',
        'Merriwell Holdings LLC',
      ]),
    )
    expect(new Set(mail.map((i) => i.dueOn))).toEqual(new Set(['2027-02-05']))
    expect(mail.find((i) => i.recipientName === 'Administrative official')?.recipientAddress).toBe(
      'Larkhaven City Hall, 210 Main Street, Larkhaven, KY 40000',
    )
  })

  it('shows a publication 22 days before the hearing as too early and 21 days before as on time', async () => {
    const first = await conditionalUseHearing()
    expect(await publicationProvedOn(first.applicationId, first.noticeSetId, d('2027-01-28'))).toBe(
      'proved_too_early',
    )
    expect(await publicationProvedOn(first.applicationId, first.noticeSetId, d('2027-01-29'))).toBe(
      'proved_on_time',
    )
  })
})

describe('a Kentucky administrative appeal', () => {
  async function warningFor(receivedNoticeOn: string) {
    return lateAppealWarning({
      form: APPEAL_FORM,
      values: { notice_received_on: receivedNoticeOn, decided_on: '2027-01-29' },
      receivedDate: d('2027-03-10'),
      calendar: await loadTownCalendar(handle.db, signal),
    })
  }

  it('warns when filed after 30 days from the receipt date, rolled past the weekend', async () => {
    expect(await warningFor('2027-02-05')).toBe(
      'Filed after the appeal window closed on March 8, 2027.',
    )
    expect(await warningFor('2027-02-12')).toBeNull()
  })

  it('meets the 60-day decision clock when the board decides', async () => {
    const applicationId = await filedOnParcel(handle.db, world, {
      typeKey: 'AA',
      receivedOn: d('2027-01-20'),
      pva: '012-00-00-005.00',
    })
    expect((await clocksOf(handle.db, applicationId, 'ky.aa.decision'))[0]).toMatchObject({
      status: 'running',
      currentDue: '2027-03-22',
    })
    atSuiteTime(d('2027-01-21'))
    const hearing = await hearingOn(
      handle.db,
      world,
      applicationId,
      await boardMeetingOn(handle.db, HEARING),
    )
    const now = atSuiteTime(HEARING)
    await proveEverything(
      handle.db,
      world,
      applicationId,
      hearing.noticeSetId,
      d('2027-02-01'),
      now,
    )
    expect(
      (await markProperlyNoticed(handle.db, world.staff, hearing.hearingId, signal, now)).ok,
    ).toBe(true)
    const held = await markHearingHeld(
      handle.db,
      world.staff,
      { hearingId: hearing.hearingId, heldOn: HEARING },
      signal,
      now,
    )
    expect(held.ok).toBe(true)
    const decided = await recordDecision(
      handle.db,
      world.staff,
      {
        applicationId,
        hearingId: hearing.hearingId,
        votedOn: HEARING,
        outcome: 'approved',
        motion: 'Move to grant the appeal.',
        votes: FIXTURE_VOTES,
        findings: 'The official misread the ordinance.',
        finalMunicipalApproval: false,
      },
      signal,
      now,
    )
    expect(decided.ok).toBe(true)
    expect((await clocksOf(handle.db, applicationId, 'ky.aa.decision'))[0]?.status).toBe('met')
  })
})
