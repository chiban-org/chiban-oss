import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, notificationOutbox } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { applicationMover } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'

let handle: TestDb
let world: AppLifecycleWorld
let mover: ReturnType<typeof applicationMover>

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
  mover = applicationMover(handle.db, world)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function closureReasonOf(id: string): Promise<string | null | undefined> {
  const [row] = await handle.db
    .select({ closureReason: applications.closureReason })
    .from(applications)
    .where(eq(applications.id, id))
  return row?.closureReason
}

async function denialNotices(id: string): Promise<number> {
  const rows = await handle.db
    .select({ id: notificationOutbox.id })
    .from(notificationOutbox)
    .where(
      and(
        eq(notificationOutbox.applicationId, id),
        eq(notificationOutbox.event, 'application_denied'),
      ),
    )
  return rows.length
}

const refuse = (id: string, patch: { closureReason?: 'notice_costs_unpaid'; cutover?: true }) =>
  mover.move(id, world.staff, { purpose: 'refuse', coreTarget: 'denied', ...patch })

describe('a refusal on the runner', () => {
  it('keeps the closure reason it was given, as a core refusal does', async () => {
    const core = await mover.made('submitted', 'BP', true)
    const pinned = await mover.made('submitted')
    expect(await refuse(core, { closureReason: 'notice_costs_unpaid' })).toMatchObject({ ok: true })
    expect(await refuse(pinned, { closureReason: 'notice_costs_unpaid' })).toMatchObject({
      ok: true,
    })
    expect(await closureReasonOf(pinned)).toBe(await closureReasonOf(core))
  })

  it('queues no denial notice for an imported refusal, as a core cutover does', async () => {
    const core = await mover.made('submitted', 'BP', true)
    const pinned = await mover.made('submitted')
    expect(await refuse(core, { cutover: true })).toMatchObject({ ok: true })
    expect(await refuse(pinned, { cutover: true })).toMatchObject({ ok: true })
    expect(await denialNotices(pinned)).toBe(await denialNotices(core))
  })
})
