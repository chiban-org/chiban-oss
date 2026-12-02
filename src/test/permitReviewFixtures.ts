import { asc, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { applications, clocks } from '@/db/schema'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import type { CoreState } from '@/features/applications/states'
import { startClocksFor } from '@/features/clocks/startClocks'
import { makeApplication } from '@/test/applicationFixtures'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import { XX_PERMIT_REVIEW, XX_REVIEW_KEY } from '@/test/packs/xx/permitReview'
import type { CivilDate } from '@/types/civilDate'

export { NO_FACTS, REVIEW_RULE } from '@/test/packs/xx/permitReview'

const signal = new AbortController().signal

export const REVIEW_NOW = new Date('2028-06-30T16:00:00Z')

let current: { db: Db; world: BoardWorld } | null = null

function context(): { db: Db; world: BoardWorld } {
  if (current === null) throw new Error('setupReviewWorld has not run')
  return current
}

export async function setupReviewWorld(
  handle: TestDb,
  options: { zbaMeetings?: string[] } = {},
): Promise<BoardWorld> {
  const world = await setupBoardWorld(handle.db, {
    pack: XX_PERMIT_REVIEW,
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
  return made.applicationId
}

export async function reviewClocks(applicationId: string) {
  const { db } = context()
  const rows = await db
    .select()
    .from(clocks)
    .where(eq(clocks.applicationId, applicationId))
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

export async function moveTo(applicationId: string, state: CoreState): Promise<void> {
  const { db } = context()
  await db.update(applications).set({ state }).where(eq(applications.id, applicationId))
}
