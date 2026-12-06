import { asc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications, clocks, documents, permitReviews } from '@/db/schema'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import type { StatePack } from '@/features/packs/schema'
import { loadPermitData } from '@/features/permits/permitData'
import { makeApplication } from '@/test/applicationFixtures'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import { suspendByMove } from '@/test/moveByTarget'
import { XX_PERMIT_REVIEW, XX_REVIEW_KEY } from '@/test/packs/xx/permitReview'
import { categoryOfStateKey } from '@/test/stateKeyCategory'
import type { CivilDate } from '@/types/civilDate'

export { NO_FACTS, REVIEW_RULE } from '@/test/packs/xx/permitReview'

const signal = new AbortController().signal

export const REVIEW_NOW = new Date('2028-06-30T16:00:00Z')

const evidenceByApplication = new Map<string, string>()
let lastPermit = ''

let current: { db: Db; world: BoardWorld } | null = null

function context(): { db: Db; world: BoardWorld } {
  if (current === null) throw new AppError(ErrorIds.DB_INVARIANT, 'setupReviewWorld has not run')
  return current
}

export async function setupReviewWorld(
  handle: TestDb,
  options: { zbaMeetings?: string[]; pack?: StatePack } = {},
): Promise<BoardWorld> {
  const world = await setupBoardWorld(handle.db, {
    pack: options.pack ?? XX_PERMIT_REVIEW,
    classificationKey: 'xx.board_variance',
    zbaMeetings: options.zbaMeetings,
  })
  current = { db: handle.db, world }
  return world
}

export async function issuedPermit(issuedOn: CivilDate): Promise<string> {
  const { db, world } = context()
  const made = await makeApplication(
    db,
    world,
    { state: 'issued', issuedOn },
    REVIEW_NOW,
    world.zbaTypeKey,
  )
  await db.transaction((tx) =>
    startClocksFor(tx, made.applicationId, 'permit_issued', issuedOn, signal),
  )
  const [doc] = await db
    .insert(documents)
    .values({
      recordKind: 'application',
      recordId: made.applicationId,
      title: 'Annual review report',
      docKind: 'attachment',
      createdByKind: 'system',
    })
    .returning({ id: documents.id })
  evidenceByApplication.set(made.applicationId, doc?.id ?? '')
  lastPermit = made.applicationId
  return made.applicationId
}

export async function openClockId(applicationId: string): Promise<string> {
  const open = (await reviewClocks(applicationId)).filter(
    (c) => c.status === 'running' || c.status === 'overdue',
  )
  return open.at(-1)?.id ?? ''
}

export function evidence(applicationId: string = lastPermit): string {
  return evidenceByApplication.get(applicationId) ?? ''
}

export interface NonCompliantDates {
  reviewedOn?: string
  reportedOn?: string
  landownerCopiedOn?: string
}

export function nonCompliant(
  applicationId: string,
  expectedClockId: string,
  dates: NonCompliantDates = {},
) {
  return {
    applicationId,
    expectedClockId,
    reviewedOn: (dates.reviewedOn ?? '2028-02-22') as CivilDate,
    noncompliance: 'Screening along the east boundary was never planted.',
    reportDocumentId: evidence(applicationId),
    reportedOn: (dates.reportedOn ?? '2028-02-24') as CivilDate,
    landownerCopiedOn: (dates.landownerCopiedOn ?? dates.reportedOn ?? '2028-02-24') as CivilDate,
  }
}

export async function reviewRow(applicationId: string) {
  const { db } = context()
  const [row] = await db
    .select()
    .from(permitReviews)
    .where(eq(permitReviews.applicationId, applicationId))
  return row
}

export async function reviewRows(applicationId: string) {
  const { db } = context()
  return await db.select().from(permitReviews).where(eq(permitReviews.applicationId, applicationId))
}

export async function permitDataOf(applicationId: string) {
  const { db } = context()
  const data = await loadPermitData(db, applicationId, signal)
  if (data === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no permit data')
  return data
}

export async function reviewClocks(applicationId: string) {
  const { db } = context()
  const rows = await db
    .select()
    .from(clocks)
    .where(clocksOfApplication(applicationId))
    .orderBy(asc(clocks.createdAt))
  return rows.filter((c) => c.ruleKey === XX_REVIEW_KEY)
}

export async function appOf(applicationId: string) {
  const { db } = context()
  const [row] = await db.select().from(applications).where(eq(applications.id, applicationId))
  return row
}

export async function staffClocks(applicationId: string) {
  const { db, world } = context()
  const view = await getStaffApplicationView(db, world.staff, applicationId, REVIEW_NOW, signal)
  return (view?.clocks ?? []).filter((c) => c.ruleKey === XX_REVIEW_KEY)
}

export async function moveTo(applicationId: string, state: string): Promise<void> {
  const { db } = context()
  if (state === 'suspended') {
    await suspendByMove(db, applicationId)
    return
  }
  await db
    .update(applications)
    .set({ state, stateCategory: categoryOfStateKey(state) })
    .where(eq(applications.id, applicationId))
}
