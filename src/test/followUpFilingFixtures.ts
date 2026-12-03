import { asc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { documents, type FollowUpKind, followUpFilings } from '@/db/schema'
import { recordDecision } from '@/features/decisions/recordDecision'
import { parseConditions } from '@/features/decisions/formParsing'
import type { FilingInput } from '@/features/followUps/filings'
import { makeApplication } from '@/test/applicationFixtures'
import { BOARD_FIXTURE_NOW } from '@/test/boardFixtures'
import { HEARING_DATE, heldXxHearing, VOTES } from '@/test/deliveryFixtures'
import { FOLLOW_UP_NOW, followUpContext } from '@/test/followUpFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export const RECORD_NOW = new Date('2027-06-30T16:00:00Z')
export const RECORD_NOW_LATER = new Date('2027-10-05T16:00:00Z')

export async function evidenceDocument(applicationId: string, title: string): Promise<string> {
  const { db } = followUpContext()
  const [doc] = await db
    .insert(documents)
    .values({
      recordKind: 'application',
      recordId: applicationId,
      title,
      docKind: 'attachment',
      createdByKind: 'system',
    })
    .returning({ id: documents.id })
  return doc?.id ?? ''
}

export async function filing(
  applicationId: string,
  kind: FollowUpKind,
  filedOn: string,
  reference: string,
): Promise<FilingInput> {
  const documentId = await evidenceDocument(applicationId, 'Recorded filing')
  return { applicationId, kind, filedOn: filedOn as CivilDate, reference, documentId }
}

export async function filingRows(applicationId: string) {
  const { db } = followUpContext()
  return await db
    .select()
    .from(followUpFilings)
    .where(eq(followUpFilings.applicationId, applicationId))
    .orderBy(asc(followUpFilings.createdAt), asc(followUpFilings.id))
}

export async function documentOnOtherApplication(): Promise<string> {
  const { db, world } = followUpContext()
  const other = await makeApplication(db, world, { state: 'decided' }, FOLLOW_UP_NOW, 'VARF')
  return await evidenceDocument(other.applicationId, 'Another application document')
}

export async function decidedRezoningWithConditions(texts: string[]): Promise<string> {
  const { db, world } = followUpContext()
  const held = await heldXxHearing(db, world, 'REZ')
  const decided = await recordDecision(
    db,
    world.staff,
    {
      ...held,
      votedOn: HEARING_DATE as CivilDate,
      outcome: 'approved_with_conditions',
      motion: 'Approve with conditions.',
      votes: VOTES,
      findings: 'Meets each criterion with the conditions.',
      conditions: parseConditions(texts.join('\n')),
    },
    signal,
    BOARD_FIXTURE_NOW,
  )
  if (!decided.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'rezoning not decided')
  return held.applicationId
}
