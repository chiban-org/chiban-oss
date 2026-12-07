import '@/test/panelForm'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { owesNotice } from '@/app/(staff)/staff/applications/[applicationId]/decisionNoticePanel'
import { inspections } from '@/db/schema'
import { itemTarget } from '@/features/applications/documentItemAccess'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { setActivePackForTest } from '@/features/packs/registry'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { listWorkQueue, type WorkQueueFilters } from '@/features/queue/workQueue'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { BLOWER_DOOR } from '@/test/documentItemFixtures'
import {
  issuedPermit,
  SUSPENSION_VARIANTS,
  type SuspensionVariant,
  setupSuspensionWorld,
  suspendedPermit,
} from '@/test/suspensionStory'

const signal = new AbortController().signal
const NOW = at('2027-04-20')
const BOTH = SUSPENSION_VARIANTS

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function permitIn(variant: SuspensionVariant, suspended: boolean): Promise<string> {
  world = await setupSuspensionWorld(handle.db, variant)
  return suspended
    ? await suspendedPermit(handle.db, world, variant)
    : await issuedPermit(handle.db, world)
}

async function applicantUpload(applicationId: string) {
  const target = await itemTarget(
    handle.db,
    world.applicant,
    { applicationId, itemKey: BLOWER_DOOR.key, role: 'applicant' },
    signal,
  )
  return target.ok ? 'open' : target.error
}

async function owesNoticeOn(applicationId: string) {
  const view = await getStaffApplicationView(handle.db, world.staff, applicationId, NOW, signal)
  return view === null ? null : owesNotice(view.stage)
}

async function queued(states: WorkQueueFilters['states']) {
  const page = await listWorkQueue(
    handle.db,
    world.staff,
    { filters: { states }, limit: 50 },
    signal,
    NOW,
  )
  return page.rows.map((r) => r.applicationId)
}

async function cancelReasons(applicationId: string) {
  const rows = await handle.db
    .select({ reason: inspections.cancelReason })
    .from(inspections)
    .where(eq(inspections.applicationId, applicationId))
  return rows.map((r) => r.reason)
}

async function staffLabel(applicationId: string) {
  return (await getStaffApplicationView(handle.db, world.staff, applicationId, NOW, signal))?.status
    .label
}

async function portalLabel(applicationId: string) {
  const view = await getPortalApplicationView(
    handle.db,
    world.applicant,
    applicationId,
    signal,
    NOW,
  )
  return view.ok ? view.value.status.portalLabel : view.error
}

describe.each(BOTH)('a suspended permit (%s)', (variant) => {
  it('closes every document stage while the permit is suspended', async () => {
    expect(await applicantUpload(await permitIn(variant, false))).toBe('open')
    expect(await applicantUpload(await suspendedPermit(handle.db, world, variant))).toBe(
      'stage_closed',
    )
  })

  it('owes no decision notice while suspended', async () => {
    expect(await owesNoticeOn(await permitIn(variant, false))).toBe(true)
    expect(await owesNoticeOn(await suspendedPermit(handle.db, world, variant))).toBe(false)
  })

  it('cancels the booked inspection as permit_suspended', async () =>
    expect(await cancelReasons(await permitIn(variant, true))).toEqual(['permit_suspended']))

  it('lists the permit under the suspended chip and not under issued', async () => {
    const permit = await permitIn(variant, true)
    expect(await queued(['suspended'])).toEqual([permit])
    expect(await queued(['issued'])).toEqual([])
  })

  it('shows Suspended as the status on the staff page and the portal', async () => {
    const permit = await permitIn(variant, true)
    expect(await staffLabel(permit)).toBe('Suspended')
    expect(await portalLabel(permit)).toBe('Suspended')
  })
})
