import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { env } from '@/config/env'
import { clocks, notificationOutbox, townCases } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import { noticeOverdueClocks } from '@/features/notifications/clockNotices'
import { sendQueuedNotifications } from '@/features/notifications/send'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_TOWN_SMOKE_KEY, XX_TOWN_SMOKE_PACK } from '@/test/packs/xx/townSmoke'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_TOWN_SMOKE_PACK)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('overdue clocks on other case kinds', () => {
  it('tells each town case manager once when its clock passes its date', async () => {
    const [row] = await handle.db
      .insert(townCases)
      .values({
        number: `TC-2027-${randomUUID().slice(0, 4)}`,
        subject: 'Curative amendment petition',
        filedOn: '2027-04-01',
        lifecycleKey: XX_TOWN_SMOKE_KEY,
        lifecycleVersion: 1,
        state: 'draft',
        stateCategory: 'intake',
        createdBy: world.staff.userId,
      })
      .returning({ id: townCases.id })
    const town: CaseRef = { kind: 'town_case', id: row?.id ?? '' }
    await handle.db.transaction((tx) =>
      openCase(
        tx,
        world.staff,
        { case: town, onDate: '2027-04-01' as CivilDate, expectedRowVersion: 0 },
        signal,
        at('2027-04-01'),
      ),
    )
    await submitPanelForm(
      handle.db,
      world.staff,
      town,
      'publish',
      { acted_on: '2027-04-05' },
      at('2027-04-05'),
    )
    const [clock] = await handle.db.select().from(clocks).where(eq(clocks.caseId, town.id))
    await handle.db
      .update(clocks)
      .set({ status: 'overdue' })
      .where(eq(clocks.id, clock?.id ?? ''))
    const notice = () =>
      handle.db.transaction((tx) => noticeOverdueClocks(tx, [clock?.id ?? ''], signal))
    await notice()
    await notice()
    const queued = await handle.db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.event, 'case_clock_overdue'))
    expect(queued.length).toBeGreaterThan(0)
    expect(new Set(queued.map((r) => r.recipientUserId)).size).toBe(queued.length)
    const mail = createMemoryTransport()
    await sendQueuedNotifications(handle.db, mail, signal, at('2027-04-20'))
    const sent = await handle.db.select().from(notificationOutbox)
    expect(sent.map((r) => r.status)).toEqual(queued.map(() => 'sent'))
    expect(sent[0]).toMatchObject({ caseKind: 'town_case', caseId: town.id, applicationId: null })
    expect(mail.sent[0]?.text).toContain(`${env.BASE_URL}/staff/cases/town_case/${town.id}`)
  })
})
