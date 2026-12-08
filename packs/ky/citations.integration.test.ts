import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { citationHearings, citations } from '@/db/schema'
import { createBoard } from '@/features/boards/boardAdmin'
import { scheduleMeeting } from '@/features/boards/meetings'
import { withResponseDue } from '@/features/citations/citationCase'
import { liveFinalOrderOf } from '@/features/citations/finalOrders'
import { addFineEntry } from '@/features/citations/fineSchedule'
import { recordCitationHearing } from '@/features/citations/hearingOutcome'
import { recordCitationHearingNotice, scheduleCitationHearing } from '@/features/citations/hearings'
import { issueCitation } from '@/features/citations/issue'
import { recordCitationResponse } from '@/features/citations/responses'
import { designateEnforcementOfficer } from '@/features/enforcement/designations'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import type { LocalOptionValue } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { CITATION_NOW, caseWithFinding, validInput } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type EnforcementWorld, setupEnforcementWorld } from '@/test/enforcementFixtures'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { downloadObject } from '@/test/objectBytes'
import { makeTestStore } from '@/test/objectStore'
import { pdfWording } from '@/test/pdfWording'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const BOARD_ON: Record<string, LocalOptionValue> = { code_enforcement_board: true }
let handle: TestDb
let store: ObjectStore
let w: EnforcementWorld
let entryId = ''

function must<T>(result: { ok: true; value: T } | { ok: false; error: unknown }, what: string): T {
  if (!result.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${what} failed: ${JSON.stringify(result.error)}`)
  }
  return result.value
}

beforeEach(async () => {
  setActivePackForTest(packById('ky'))
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await setupEnforcementWorld(handle.db)
  await publishLocalOptions(handle.db, w.admin, BOARD_ON)
  must(
    await designateEnforcementOfficer(
      handle.db,
      w.admin,
      {
        userId: w.staff.userId,
        title: 'Code Enforcement Officer',
        adoptingAuthority: 'City Council',
        adoptedOn: '2027-01-05',
      },
      signal,
    ),
    'designate',
  )
  entryId = must(
    await addFineEntry(
      handle.db,
      w.admin,
      {
        offerKey: 'ordinance',
        ordinanceSection: 'Larkhaven Code of Ordinances 94.02',
        label: 'Junked vehicles in the yard',
        fine: { kind: 'two_fines', uncontestedFineCents: 5000, contestedMaxCents: 25000 },
        effectiveFrom: d('2027-01-01'),
        civilOffenseConfirmed: true,
      },
      signal,
    ),
    'fine entry',
  ).entryId
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function issued(): Promise<string> {
  const { caseId, findingId } = await caseWithFinding(handle.db, w, 'other_local_ordinance')
  return must(
    await issueCitation(
      handle.db,
      store,
      w.staff,
      { ...validInput(caseId, findingId, entryId), violatorAddress: '14 Birch Lane, Larkhaven' },
      signal,
      CITATION_NOW,
    ),
    'issue citation',
  ).citationId
}

async function responseDueOf(citationId: string): Promise<string | undefined> {
  const [row] = await handle.db.select().from(citations).where(eq(citations.id, citationId))
  return row === undefined ? undefined : (await withResponseDue(handle.db, row)).responseDue.due
}

async function boardMeeting(meetingDate: string): Promise<string> {
  const boardId = must(
    await createBoard(
      handle.db,
      w.admin,
      {
        name: 'Larkhaven Code Enforcement Board',
        shortName: 'Code Enforcement Board',
        kind: 'code_enforcement_board',
      },
      signal,
    ),
    'board',
  ).boardId
  return must(
    await scheduleMeeting(
      handle.db,
      w.staff,
      { boardId, meetingDate: d(meetingDate), kind: 'regular', location: 'City Hall' },
      signal,
    ),
    'meeting',
  ).meetingId
}

async function scheduledHearing(): Promise<{ citationId: string; hearingId: string }> {
  const citationId = await issued()
  must(
    await recordCitationResponse(
      handle.db,
      w.staff,
      { citationId, kind: 'hearing_requested', receivedOn: d('2027-03-10') },
      signal,
      new Date('2027-03-10T17:00:00Z'),
    ),
    'hearing request',
  )
  const meetingId = await boardMeeting('2027-04-13')
  const { hearingId } = must(
    await scheduleCitationHearing(
      handle.db,
      w.staff,
      { citationId, meetingId },
      signal,
      new Date('2027-04-01T16:00:00Z'),
    ),
    'schedule hearing',
  )
  return { citationId, hearingId }
}

describe('a Kentucky code enforcement board citation', () => {
  it('is due seven calendar days after it is issued', async () => {
    expect(await responseDueOf(await issued())).toBe('2027-03-12')
  })

  it('is due seven business days after it is issued when the town counts business days', async () => {
    await publishLocalOptions(handle.db, w.admin, {
      ...BOARD_ON,
      citation_response_business_days: true,
    })
    expect(await responseDueOf(await issued())).toBe('2027-03-16')
  })

  it('needs hearing notice seven days before the board meeting', async () => {
    const { hearingId } = await scheduledHearing()
    const [hearing] = await handle.db
      .select()
      .from(citationHearings)
      .where(eq(citationHearings.id, hearingId))
    expect(hearing?.noticeDue.due).toBe('2027-04-06')
  })

  it('opens the 30-day District Court appeal on an upheld order', async () => {
    const { citationId, hearingId } = await scheduledHearing()
    must(
      await recordCitationHearingNotice(
        handle.db,
        w.staff,
        { hearingId, sentOn: d('2027-04-02'), method: 'certified_mail' },
        signal,
        new Date('2027-04-02T16:00:00Z'),
      ),
      'hearing notice',
    )
    must(
      await recordCitationHearing(
        handle.db,
        store,
        w.staff,
        {
          hearingId,
          result: {
            appeared: true,
            outcome: 'upheld',
            findings: 'Two junked vehicles were kept in the front yard on March 4, 2027.',
            orderIssuedOn: d('2027-04-13'),
            fineCents: 20000,
            remedy: null,
          },
        },
        signal,
        new Date('2027-04-13T23:30:00Z'),
      ),
      'hold hearing',
    )
    const order = await liveFinalOrderOf(handle.db, citationId)
    expect(order?.appealDue?.due).toBe('2027-05-13')
    if (order?.documentId == null) throw new Error('no final order document')
    const text = (
      await pdfWording(await downloadObject(handle.db, store, order.documentId))
    ).replace(/\s+/g, ' ')
    expect(text).toContain('District Court of the county within 30 days')
  })
})
