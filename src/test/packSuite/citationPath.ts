import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { citations, type ProvisionKind } from '@/db/schema'
import { createBoard } from '@/features/boards/boardAdmin'
import { scheduleMeeting } from '@/features/boards/meetings'
import { offerCovers, packCitationRule } from '@/features/citations/citationRule'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { liveFinalOrderOf, recordFinalOrderNotice } from '@/features/citations/finalOrders'
import { addFineEntry } from '@/features/citations/fineSchedule'
import { recordCitationHearing } from '@/features/citations/hearingOutcome'
import { recordCitationHearingNotice, scheduleCitationHearing } from '@/features/citations/hearings'
import { issueCitation } from '@/features/citations/issue'
import { recordCitationResponse } from '@/features/citations/responses'
import { designateEnforcementOfficer } from '@/features/enforcement/designations'
import { activePack } from '@/features/packs/registry'
import type { CitationOffer, LocalOptionValue } from '@/features/packs/schema'
import type { EnforcementWorld } from '@/test/enforcementFixtures'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { afterSuiteMeetingStart, atSuiteTime } from '@/test/packSuite/clock'
import type { SuiteWorld } from '@/test/packSuite/world'
import { addDays, type CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const FINE_CENTS = 10000

export interface CitationDrive {
  readonly db: Db
  readonly world: SuiteWorld
  readonly enforcement: EnforcementWorld
  readonly planDates: readonly CivilDate[]
  readonly provisionKind: ProvisionKind
  readonly snapshot: (title: string, on: CivilDate) => Promise<void>
}

function must<T>(result: { ok: true; value: T } | { ok: false; error: unknown }, what: string): T {
  if (!result.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${what} failed: ${JSON.stringify(result.error)}`)
  }
  return result.value
}

function planDate(drive: CitationDrive, index: number): CivilDate {
  const found = drive.planDates[index]
  if (found === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no plan date ${index}`)
  return found
}

function openingValues(offer: CitationOffer): Record<string, LocalOptionValue> {
  return Object.fromEntries(
    offer.when.map((c): [string, LocalOptionValue] =>
      'is' in c ? [c.option, c.is] : [c.option, c.in[0] ?? null],
    ),
  )
}

async function citeCase(drive: CitationDrive, caseId: string, findingId: string) {
  const { db, world, enforcement } = drive
  const rule = packCitationRule()
  const offer = rule?.offers.find((o) => offerCovers(o, drive.provisionKind))
  if (offer === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no offer covers the finding')
  const issuedOn = planDate(drive, 0)
  await publishLocalOptions(db, world.admin, openingValues(offer))
  const entry = must(
    await addFineEntry(
      db,
      world.admin,
      {
        offerKey: offer.key,
        ordinanceSection: 'Town Ordinance Section 12',
        label: 'Junked vehicles in the yard',
        fine: { kind: 'single', fineCents: FINE_CENTS },
        effectiveFrom: '2027-01-01' as CivilDate,
        civilOffenseConfirmed: true,
      },
      signal,
    ),
    'fine entry',
  )
  must(
    await designateEnforcementOfficer(
      db,
      world.admin,
      {
        userId: enforcement.staff.userId,
        title: 'Code Enforcement Officer',
        adoptingAuthority: 'Select Board',
        adoptedOn: '2027-01-05',
      },
      signal,
    ),
    'designate',
  )
  return must(
    await issueCitation(
      db,
      world.store,
      enforcement.staff,
      {
        caseId,
        findingId,
        fineEntryId: entry.entryId,
        issuedOn,
        issuedAtMinute: 600,
        violatorName: 'Robin Renter',
        violatorAddress: '14 Birch Lane',
        offenseOn: addDays(issuedOn, -1),
        offenseAtMinute: 540,
        facts: 'Two junked vehicles were kept in the front yard.',
        service: { method: 'personal' },
        deliveredToOfficial: { name: 'Dana Clerk', on: issuedOn },
      },
      signal,
    ),
    'issue citation',
  )
}

async function defaultBranch(drive: CitationDrive, citationId: string): Promise<string | null> {
  const day = planDate(drive, 2)
  atSuiteTime(day)
  await drive.db.transaction((tx) => enterDefaultFinalOrders(tx, day, signal))
  const order = await liveFinalOrderOf(drive.db, citationId)
  if (order === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no default order')
  must(
    await recordFinalOrderNotice(
      drive.db,
      drive.world.store,
      drive.enforcement.staff,
      { finalOrderId: order.id, sentOn: day, method: 'first_class_mail' },
      signal,
    ),
    'final order notice',
  )
  return (await liveFinalOrderOf(drive.db, citationId))?.documentId ?? null
}

async function hearingBranch(drive: CitationDrive, citationId: string): Promise<string | null> {
  const { db, world, enforcement } = drive
  const issuedOn = planDate(drive, 0)
  const meetingDate = planDate(drive, 1)
  must(
    await recordCitationResponse(
      db,
      enforcement.staff,
      { citationId, kind: 'hearing_requested', receivedOn: issuedOn },
      signal,
    ),
    'hearing request',
  )
  const type = activePack().manifest.boardTypes.find((t) => t.function === 'enforcement')
  if (type === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no enforcement board type')
  const board = must(
    await createBoard(
      db,
      world.admin,
      { name: type.label, shortName: type.defaultShortName, kind: type.key },
      signal,
    ),
    'enforcement board',
  )
  const meeting = must(
    await scheduleMeeting(
      db,
      enforcement.staff,
      { boardId: board.boardId, meetingDate, kind: 'regular', location: 'Town Hall' },
      signal,
    ),
    'meeting',
  )
  const { hearingId } = must(
    await scheduleCitationHearing(
      db,
      enforcement.staff,
      { citationId, meetingId: meeting.meetingId },
      signal,
    ),
    'schedule hearing',
  )
  await drive.snapshot('Plan after the hearing is scheduled', issuedOn)
  must(
    await recordCitationHearingNotice(
      db,
      enforcement.staff,
      { hearingId, sentOn: issuedOn, method: 'certified_mail' },
      signal,
    ),
    'hearing notice',
  )
  afterSuiteMeetingStart(meetingDate)
  const held = must(
    await recordCitationHearing(
      db,
      world.store,
      enforcement.staff,
      {
        hearingId,
        result: {
          appeared: true,
          outcome: 'upheld',
          findings: 'Two junked vehicles were kept in the front yard.',
          orderIssuedOn: meetingDate,
          fineCents: FINE_CENTS,
          remedy: null,
        },
      },
      signal,
    ),
    'hearing',
  )
  must(
    await recordFinalOrderNotice(
      db,
      world.store,
      enforcement.staff,
      { finalOrderId: held.finalOrderId, sentOn: meetingDate, method: 'certified_mail' },
      signal,
    ),
    'final order notice',
  )
  const order = await liveFinalOrderOf(db, citationId)
  return order?.id === held.finalOrderId ? order.documentId : null
}

async function citationDocumentOf(db: Db, citationId: string): Promise<string | null> {
  const [row] = await db
    .select({ documentId: citations.documentId })
    .from(citations)
    .where(eq(citations.id, citationId))
  return row?.documentId ?? null
}

export async function citationPath(
  drive: CitationDrive,
  branch: 'default' | 'hearing_upheld',
  caseId: string,
  findingId: string,
): Promise<{
  caseId: string
  heading: string
  documentId: string | null
  finalOrderDocumentId: string | null
}> {
  const issued = await citeCase(drive, caseId, findingId)
  await drive.snapshot('Plan after the citation is issued', planDate(drive, 0))
  const citationDocumentId = await citationDocumentOf(drive.db, issued.citationId)
  const finalOrderDocumentId =
    branch === 'default'
      ? await defaultBranch(drive, issued.citationId)
      : await hearingBranch(drive, issued.citationId)
  return { caseId, heading: 'Citation', documentId: citationDocumentId, finalOrderDocumentId }
}
