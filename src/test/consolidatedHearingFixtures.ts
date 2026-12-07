import { and, desc, eq, sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, clocks, hearings, noticeSets } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { projectCaseOf } from '@/features/projects/projectCases'
import {
  type BoardWorld,
  boardIdSql,
  boardTypeBody,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, proveEverything, recipient } from '@/test/noticeFixtures'
import { XX_CONSOLIDATED_PACK } from '@/test/packs/xx/consolidatedHearing'
import { XX_PB_SUBDIVISION_KEY } from '@/test/packs/xx/variants'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

export const HEARING_ON = '2027-05-04'
export const LATER_ON = '2027-05-18'
const SUB_TYPE_KEY = 'SUB'
export const at = (s: string) => new Date(`${s}T16:00:00Z`)

export const cw = {} as {
  handle: TestDb
  world: BoardWorld
  variance: string
  subdivision: string
  project: CaseRef
}

export const db = () => cw.handle.db

async function actions() {
  return await import('@/app/(staff)/staff/boards/hearings/actions')
}

export async function meetingOn(date: string): Promise<string> {
  const rows = await db().query.boardMeetings.findMany({
    where: (m, { and: both, eq: same }) =>
      both(same(m.meetingDate, date), same(m.boardId, boardIdSql('zba'))),
  })
  return rows[0]?.id ?? ''
}

export async function underReview(typeKey: string): Promise<string> {
  const id = await submitBoardApplication(db(), cw.world, typeKey, '2027-03-02')
  await db()
    .update(applications)
    .set({ state: 'under_review', stateCategory: 'open' })
    .where(eq(applications.id, id))
  await issueListWithRecipients(db(), cw.world, id, [recipient(1), recipient(2)])
  return id
}

export async function latestHearingOf(caseId: string): Promise<string> {
  const [row] = await db()
    .select({ id: hearings.id })
    .from(hearings)
    .where(eq(hearings.caseId, caseId))
    .orderBy(desc(hearings.createdAt))
  return row?.id ?? ''
}

async function scheduled(entries: Record<string, string>, caseId: string): Promise<string> {
  const { scheduleHearingAction } = await actions()
  const result = await postAction(
    db(),
    cw.world.staff,
    scheduleHearingAction,
    entries,
    at('2027-04-01'),
  )
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, `schedule: ${JSON.stringify(result)}`)
  return await latestHearingOf(caseId)
}

export async function scheduleProjectHearing(owner: CaseRef, meetingId: string): Promise<string> {
  const entries = { caseKind: owner.kind, caseId: owner.id, meetingId, kind: 'public_hearing' }
  return await scheduled(entries, owner.id)
}

export async function scheduleHearing(applicationId: string, meetingId: string): Promise<string> {
  return await scheduled({ applicationId, meetingId, kind: 'public_hearing' }, applicationId)
}

export async function noticeSetOf(hearingId: string) {
  const [row] = await db()
    .select({
      setId: noticeSets.id,
      ownerCaseKind: noticeSets.ownerCaseKind,
      ownerCaseId: noticeSets.ownerCaseId,
    })
    .from(hearings)
    .innerJoin(noticeSets, eq(noticeSets.id, hearings.noticeSetId))
    .where(eq(hearings.id, hearingId))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no notice set')
  return row
}

export async function proveAll(hearingId: string, owner = cw.variance) {
  const { setId } = await noticeSetOf(hearingId)
  await proveEverything(db(), cw.world, owner, setId, '2027-04-02' as CivilDate, at('2027-04-02'))
}

export async function markNoticed(hearingId: string, on: string) {
  const { markProperlyNoticedAction } = await actions()
  await proveAll(hearingId)
  expect(
    await postAction(db(), cw.world.staff, markProperlyNoticedAction, { hearingId }, at(on)),
  ).toMatchObject({ ok: true })
}

export async function postHeld(hearingId: string, heldOn: string) {
  const { markHeldAction } = await actions()
  return await postAction(db(), cw.world.staff, markHeldAction, { hearingId, heldOn }, at(heldOn))
}

export async function markHeld(hearingId: string, heldOn: string) {
  await markNoticed(hearingId, heldOn)
  expect(await postHeld(hearingId, heldOn)).toMatchObject({ ok: true })
}

export async function clockOf(applicationId: string, ruleKey: string) {
  const [row] = await db()
    .select()
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, ruleKey)))
  return row
}

export async function hearingRow(hearingId: string) {
  const [row] = await db().select().from(hearings).where(eq(hearings.id, hearingId))
  return row
}

export async function projectRowIsFree(ref: CaseRef): Promise<boolean> {
  try {
    await db().transaction((tx) =>
      tx.execute(sql`select id from project_cases where id = ${ref.id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

export function consolidatedWorld() {
  beforeAll(() => {
    setActivePackForTest(XX_CONSOLIDATED_PACK)
  })
  afterAll(() => {
    setActivePackForTest(null)
  })
  beforeEach(async () => {
    cw.handle = await makeTestDb()
    cw.world = await setupBoardWorld(cw.handle.db, {
      zbaMeetings: [HEARING_ON, LATER_ON],
      pack: XX_CONSOLIDATED_PACK,
      classificationKey: 'xx.board_variance',
    })
    const body = boardTypeBody(
      XX_PB_SUBDIVISION_KEY,
      SUB_TYPE_KEY,
      SUB_TYPE_KEY,
      {},
      XX_CONSOLIDATED_PACK,
    )
    await saveAndPublish(cw.handle.db, cw.world.admin, 'application_type', SUB_TYPE_KEY, body)
    cw.variance = await underReview(cw.world.zbaTypeKey)
    cw.subdivision = await underReview(SUB_TYPE_KEY)
    const ref = await projectCaseOf(cw.handle.db, cw.world.projectId)
    if (ref === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no project case')
    cw.project = ref
  })
  afterEach(async () => {
    await cw.handle.drop()
  })
}
