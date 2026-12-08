import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { notificationOutbox } from '@/db/schema'
import { queueCaseNotification } from '@/features/notifications/queue'
import { makeTestDb, type TestDb } from '@/test/db'
import { insertInspection, setupInspectionWorld } from '@/test/inspectionFixtures'

const signal = new AbortController().signal
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  await handle.drop()
})

describe('a clock notice on an inspection', () => {
  it('carries the number of the application the inspection belongs to', async () => {
    const world = await setupInspectionWorld(handle.db)
    const inspectionId = await insertInspection(handle.db, world.trade.applicationId, 'rough')
    await handle.db.transaction((tx) =>
      queueCaseNotification(
        tx,
        {
          event: 'clock_overdue',
          owner: { kind: 'inspection', id: inspectionId },
          recipientUserIds: [world.inspector.userId],
        },
        signal,
      ),
    )
    const [queued] = await handle.db.select().from(notificationOutbox)
    expect(queued?.payload).toMatchObject({ number: world.trade.number })
  })
})
