import '@/test/panelForm'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { inspections } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { bookScheduledSlot } from '@/test/inspectionSlots'
import {
  activeHoldKinds,
  appealCasesOf,
  clockOf,
  issuanceSteps,
  issuedPermitOn,
  setupIssuanceWorld,
} from '@/test/issuanceAppealWorld'
import { XX_APPEAL_STAY, XX_VT_APPEALS } from '@/test/packs/xx/vermontAppeal'
import { addDays, type CivilDate } from '@/types/civilDate'

const VALIDITY = 'xx.bp.validity'
let handle: TestDb
let world: AppLifecycleWorld
let permit: string
let steps: ReturnType<typeof issuanceSteps>

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupIssuanceWorld(handle.db, XX_VT_APPEALS)
  permit = await issuedPermitOn(handle.db, world)
  steps = issuanceSteps(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function vtAppeal(filedOn: string): Promise<string> {
  const before = new Set((await appealCasesOf(handle.db, permit)).map((a) => a.id))
  expect(await steps.recordAppealForm(permit, filedOn)).toMatchObject({ ok: true })
  const opened = (await appealCasesOf(handle.db, permit)).find((a) => !before.has(a.id))
  return opened?.id ?? ''
}

async function resolveVt(appealId: string, outcome: 'permit_upheld', resolvedOn: string) {
  const open = (await appealCasesOf(handle.db, permit)).filter(
    (a) => a.stateCategory !== 'closed_approved' && a.stateCategory !== 'closed_other',
  )
  expect(open[0]?.id).toBe(appealId)
  expect(await steps.resolveAppealForm(permit, { resolvedOn, outcome })).toMatchObject({ ok: true })
}

async function inspectionCancellations(): Promise<number> {
  const rows = await handle.db
    .select({ status: inspections.status })
    .from(inspections)
    .where(eq(inspections.applicationId, permit))
  return rows.filter((r) => r.status === 'cancelled').length
}

describe('two appeals holding one permit (24 V.S.A. § 4465(a))', () => {
  it('keeps the permit held after one of two appeals ends, and extends by the union when both end', async () => {
    await bookScheduledSlot(handle.db, permit, world.staff.userId)
    const before = (await clockOf(handle.db, permit, VALIDITY)).currentDue as CivilDate
    const a = await vtAppeal('2027-04-11')
    const b = await vtAppeal('2027-04-21')
    expect(await activeHoldKinds(handle.db, permit)).toEqual([XX_APPEAL_STAY, XX_APPEAL_STAY])
    await resolveVt(a, 'permit_upheld', '2027-05-01')
    expect(await clockOf(handle.db, permit, VALIDITY)).toMatchObject({
      status: 'stopped',
      currentDue: before,
    })
    await resolveVt(b, 'permit_upheld', '2027-05-11')
    expect(await clockOf(handle.db, permit, VALIDITY)).toMatchObject({
      status: 'running',
      currentDue: addDays(before, 30),
    })
    expect(await inspectionCancellations()).toBe(1)
  })
})
