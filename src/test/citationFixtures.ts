import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { type ProvisionKind, users } from '@/db/schema'
import { createBoard } from '@/features/boards/boardAdmin'
import { scheduleMeeting } from '@/features/boards/meetings'
import { boardForKind } from '@/features/boards/townBoards'
import { addFineEntry } from '@/features/citations/fineSchedule'
import { type IssueCitationInput, issueCitation } from '@/features/citations/issue'
import { recordCitationResponse } from '@/features/citations/responses'
import { moveEnforcementCase, openEnforcementCase } from '@/features/enforcement/cases'
import { designateEnforcementOfficer } from '@/features/enforcement/designations'
import { recordFinding } from '@/features/enforcement/findings'
import { sweepLifecycleOutcomes } from '@/features/lifecycle/runner/sweep'
import type { ObjectStore } from '@/features/storage/objectStore'
import {
  type EnforcementWorld,
  FIXTURE_NOW,
  setupEnforcementWorld,
} from '@/test/enforcementFixtures'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { XX_CITATION_OPTIONS_ON } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export const CITATION_NOW = new Date('2027-03-05T17:00:00Z')
export const ISSUED = '2027-03-05' as CivilDate
export const OFFICER_NAME = 'Ira Inspector'

export interface CitationWorld extends EnforcementWorld {
  entryId: string
}

function must<T>(result: { ok: true; value: T } | { ok: false; error: unknown }, what: string): T {
  if (!result.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${what} failed: ${JSON.stringify(result.error)}`)
  }
  return result.value
}

export async function citationWorld(db: Db): Promise<CitationWorld> {
  const world = await setupEnforcementWorld(db)
  await db.update(users).set({ displayName: OFFICER_NAME }).where(eq(users.id, world.staff.userId))
  await publishLocalOptions(db, world.admin, XX_CITATION_OPTIONS_ON)
  must(
    await designateEnforcementOfficer(
      db,
      world.admin,
      {
        userId: world.staff.userId,
        title: 'Code Enforcement Officer',
        adoptingAuthority: 'Select Board',
        adoptedOn: '2027-01-05',
      },
      signal,
    ),
    'designate',
  )
  const entry = must(
    await addFineEntry(
      db,
      world.admin,
      {
        offerKey: 'zoning',
        ordinanceSection: 'Vellmora Zoning Code 7.2',
        label: 'Parking in a front yard',
        fine: { kind: 'two_fines', uncontestedFineCents: 5000, contestedMaxCents: 25000 },
        effectiveFrom: '2027-01-01' as CivilDate,
        civilOffenseConfirmed: true,
      },
      signal,
    ),
    'fine entry',
  )
  return { ...world, entryId: entry.entryId }
}

export const FINDING_FACTS = 'Cars were parked in the front yard.'

export async function caseWithFinding(
  db: Db,
  world: EnforcementWorld,
  provisionKind: ProvisionKind = 'zoning_ordinance',
  now: Date = FIXTURE_NOW,
): Promise<{ caseId: string; findingId: string }> {
  const opened = must(
    await openEnforcementCase(db, world.staff, { locationText: '14 Birch Lane' }, signal, now),
    'open case',
  )
  must(
    await moveEnforcementCase(
      db,
      world.staff,
      { caseId: opened.caseId, purpose: 'investigate', expectedRowVersion: 1 },
      signal,
      now,
    ),
    'investigate',
  )
  const finding = must(
    await recordFinding(
      db,
      world.staff,
      {
        caseId: opened.caseId,
        provisionKind,
        provisionRef: 'Vellmora Zoning Code 7.2',
        facts: FINDING_FACTS,
        inspectionDate: '2027-02-20',
      },
      signal,
      now,
    ),
    'finding',
  )
  return { caseId: opened.caseId, findingId: finding.findingId }
}

export function validInput(caseId: string, findingId: string, entryId: string): IssueCitationInput {
  return {
    caseId,
    findingId,
    fineEntryId: entryId,
    issuedOn: ISSUED,
    issuedAtMinute: 840,
    violatorName: 'Robin Renter',
    violatorAddress: '14 Birch Lane, Vellmora',
    offenseOn: '2027-03-04' as CivilDate,
    offenseAtMinute: 570,
    facts: FINDING_FACTS,
    service: { method: 'personal' },
    deliveredToOfficial: { name: 'Dana Clerk', on: ISSUED },
  }
}

export async function issuedCitation(
  db: Db,
  store: ObjectStore,
  world: CitationWorld,
): Promise<{ caseId: string; findingId: string; citationId: string; number: string }> {
  const { caseId, findingId } = await caseWithFinding(db, world)
  const issued = must(
    await issueCitation(
      db,
      store,
      world.staff,
      validInput(caseId, findingId, world.entryId),
      signal,
      CITATION_NOW,
    ),
    'issue citation',
  )
  return { caseId, findingId, ...issued }
}

export const HEARING_REQUEST_NOW = new Date('2027-03-20T17:00:00Z')

export async function codeBoardMeeting(
  db: Db,
  world: EnforcementWorld,
  meetingDate: string,
): Promise<string> {
  const existing = await boardForKind(db, 'code_board', signal)
  const boardId =
    existing?.id ??
    must(
      await createBoard(
        db,
        world.admin,
        { name: 'Vellmora Code Board', shortName: 'Code Board', kind: 'code_board' },
        signal,
      ),
      'code board',
    ).boardId
  return must(
    await scheduleMeeting(
      db,
      world.staff,
      { boardId, meetingDate: meetingDate as CivilDate, kind: 'regular', location: 'Town Hall' },
      signal,
    ),
    'meeting',
  ).meetingId
}

export async function requestedCitation(
  db: Db,
  store: ObjectStore,
  world: CitationWorld,
): Promise<{ caseId: string; findingId: string; citationId: string; number: string }> {
  const issued = await issuedCitation(db, store, world)
  must(
    await recordCitationResponse(
      db,
      world.staff,
      {
        citationId: issued.citationId,
        kind: 'hearing_requested',
        receivedOn: '2027-03-10' as CivilDate,
      },
      signal,
      HEARING_REQUEST_NOW,
    ),
    'hearing request',
  )
  return issued
}

export async function enterDefaults(db: Db, today: string): Promise<string[]> {
  const swept = await db.transaction((tx) => sweepLifecycleOutcomes(tx, today as CivilDate, signal))
  if (swept.failures.length > 0) {
    throw new AppError(ErrorIds.DB_INVARIANT, `default failed: ${swept.failures.join('; ')}`)
  }
  return swept.fired.flatMap((label) =>
    label.startsWith('citation:') ? [label.slice('citation:'.length)] : [],
  )
}
