import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appeals, notificationOutbox, projectCases } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { MESSAGES } from '@/features/notifications/messages'
import { type NotificationPayload, queueCaseNotification } from '@/features/notifications/queue'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'

const signal = new AbortController().signal
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

async function appealCase(applicationId: string | null): Promise<CaseRef> {
  const [row] = await handle.db
    .insert(appeals)
    .values({ applicationId, filedOn: '2027-01-05' })
    .returning({ id: appeals.id })
  return { kind: 'appeal', id: row?.id ?? '' }
}

async function projectCase(): Promise<CaseRef> {
  const [row] = await handle.db
    .insert(projectCases)
    .values({
      projectId: world.projectId,
      lifecycleKey: 'xx.project',
      lifecycleVersion: 1,
      state: 'open',
      stateCategory: 'open',
      createdOn: '2027-01-05',
    })
    .returning({ id: projectCases.id })
  return { kind: 'project_case', id: row?.id ?? '' }
}

async function rendered(owner: CaseRef) {
  await handle.db.transaction((tx) =>
    queueCaseNotification(
      tx,
      {
        event: 'case_clock_overdue',
        owner,
        recipientUserIds: [world.staff.userId],
        extra: { clockLabel: 'Decision', dueOn: '2027-02-01' },
      },
      signal,
    ),
  )
  const [row] = await handle.db
    .select({ payload: notificationOutbox.payload })
    .from(notificationOutbox)
    .where(eq(notificationOutbox.caseId, owner.id))
  const message = MESSAGES.case_clock_overdue({
    applicationId: owner.id,
    case: owner,
    payload: row?.payload as NotificationPayload,
    townName: 'Town of Alder Pond',
  })
  expect(`${message.subject}\n${message.text}`).not.toMatch(/,\s*,| :/)
  return message
}

describe('the reference a case clock notice gives for a case with no number of its own', () => {
  it('names an appeal by the number of its application', async () => {
    const app = await makeApplication(handle.db, world)
    const message = await rendered(await appealCase(app.applicationId))
    expect(message.subject).toBe(`Deadline passed: appeal ${app.number}, Decision`)
    expect(message.text).toContain(
      `Decision for appeal ${app.number}: it was due February 1, 2027 and has passed.`,
    )
  })

  it('names an appeal with no application by its kind alone', async () => {
    const message = await rendered(await appealCase(null))
    expect(message.subject).toBe('Deadline passed: appeal, Decision')
    expect(message.text).toContain('Decision for appeal: it was due February 1, 2027')
  })

  it('names a project case by its project title', async () => {
    const message = await rendered(await projectCase())
    expect(message.subject).toBe('Deadline passed: project Garage addition, Decision')
    expect(message.text).toContain('Decision for project Garage addition: it was due')
  })
})
