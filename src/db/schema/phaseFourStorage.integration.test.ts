import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  applications,
  caseEvents,
  hearings,
  noticeSets,
  parcelAreas,
  projectCases,
  projects,
} from '@/db/schema'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { expectDbError } from '@/test/dbErrors'
import { type ScheduledHearing, scheduledZbaHearing } from '@/test/hearingFixtures'

let handle: TestDb
let world: BoardWorld
let hearing: ScheduledHearing
let otherAppId: string
let projectId: string
let parcelId: string

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { zbaMeetings: ['2027-04-15'] })
  hearing = await scheduledZbaHearing(handle.db, world)
  otherAppId = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-03')
  const [project] = await handle.db
    .select({ id: projects.id, parcelId: projects.parcelId })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .where(eq(applications.id, hearing.applicationId))
  projectId = project?.id ?? ''
  parcelId = project?.parcelId ?? ''
})
afterAll(async () => {
  await handle.drop()
})

async function hearingRow(id: string) {
  const [row] = await handle.db.select().from(hearings).where(eq(hearings.id, id))
  return row
}

async function noticeSetOwnerOf(scheduled: ScheduledHearing) {
  const [row] = await handle.db
    .select({ ownerCaseKind: noticeSets.ownerCaseKind, ownerCaseId: noticeSets.ownerCaseId })
    .from(noticeSets)
    .where(eq(noticeSets.id, scheduled.noticeSetId))
  return row
}

async function insertProjectCase(id: string) {
  await handle.db.insert(projectCases).values({
    projectId: id,
    lifecycleKey: 'xx.project',
    lifecycleVersion: 1,
    state: 'open',
    stateCategory: 'open',
    createdOn: '2027-03-01',
  })
}

async function deliver(memberId: string, sourceEventId: string) {
  await handle.db.insert(caseEvents).values({
    caseKind: 'application',
    caseId: memberId,
    eventKey: 'xx.final_approval',
    effectiveOn: '2027-03-10',
    source: 'reserved',
    deliveredFrom: sourceEventId,
    recordedAt: new Date('2027-03-10T16:00:00Z'),
  })
}

describe('phase 4 storage', () => {
  it('makes the application the owner of a hearing scheduled for it', async () => {
    expect(await hearingRow(hearing.hearingId)).toMatchObject({
      caseKind: 'application',
      caseId: hearing.applicationId,
    })
  })

  it('refuses an application hearing whose owner differs from its application', async () => {
    await expectDbError(
      handle.db
        .update(hearings)
        .set({ caseId: otherAppId })
        .where(eq(hearings.id, hearing.hearingId)),
      /hearings_application_owner_ck/,
    )
  })

  it('refuses an application hearing with no application id', async () => {
    await expectDbError(
      handle.db
        .update(hearings)
        .set({ applicationId: null })
        .where(eq(hearings.id, hearing.hearingId)),
      /hearings_application_owner_ck/,
    )
  })

  it('keeps one open area per parcel', async () => {
    await handle.db
      .insert(parcelAreas)
      .values({ parcelId, areaKind: 'xx.city', validFrom: '2027-01-01' })
    await expect(
      handle.db
        .insert(parcelAreas)
        .values({ parcelId, areaKind: 'xx.etj', validFrom: '2027-02-01' }),
    ).rejects.toThrow()
  })

  it('keeps one project case per project', async () => {
    await insertProjectCase(projectId)
    await expect(insertProjectCase(projectId)).rejects.toThrow()
  })

  it('delivers an event to a member once', async () => {
    const [source] = await handle.db
      .insert(caseEvents)
      .values({
        caseKind: 'project_case',
        caseId: randomUUID(),
        eventKey: 'xx.final_approval',
        effectiveOn: '2027-03-10',
        source: 'reserved',
        recordedAt: new Date('2027-03-10T16:00:00Z'),
      })
      .returning({ id: caseEvents.id })
    const sourceEventId = source?.id ?? ''
    await deliver(hearing.applicationId, sourceEventId)
    await expect(deliver(hearing.applicationId, sourceEventId)).rejects.toThrow()
  })

  it('owns a notice set written for a hearing by the application', async () => {
    expect(await noticeSetOwnerOf(hearing)).toEqual({
      ownerCaseKind: 'application',
      ownerCaseId: hearing.applicationId,
    })
  })
})
