import '@/test/panelForm'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks, notificationOutbox, townCases } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import { noticeOverdueClocks } from '@/features/notifications/clockNotices'
import { sendQueuedNotifications } from '@/features/notifications/send'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  appealCasesOf,
  issuanceSteps,
  issuedPermitOn,
  setupIssuanceWorld,
} from '@/test/issuanceAppealWorld'
import { XX_ISSUANCE_HOLD } from '@/test/packs/xx/issuanceAppealHold'
import { grant, revoke, staffWith } from '@/test/staffUsers'

const signal = new AbortController().signal
let handle: TestDb
let world: AppLifecycleWorld
let reviewer: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupIssuanceWorld(handle.db, XX_ISSUANCE_HOLD)
  await grant(handle.db, 'reviewer', 'application.manage')
  reviewer = await staffWith(handle.db, ['reviewer'])
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function overdueClockOn(owner: CaseRef): Promise<void> {
  const [clock] = await handle.db
    .insert(clocks)
    .values({
      caseKind: owner.kind,
      caseId: owner.id,
      ruleKey: 'xx.bp.decision',
      ruleVersion: 1,
      packVersion: '1',
      startEvent: 'received',
      startDate: '2027-04-01',
      lengthUnit: 'days',
      lengthValue: 5,
      countingMethod: 'stored',
      computedDue: '2027-04-06',
      currentDue: '2027-04-06',
      status: 'overdue',
      source: 'pack_rule',
    })
    .returning({ id: clocks.id })
  await handle.db.transaction((tx) => noticeOverdueClocks(tx, [clock?.id ?? ''], signal))
}

async function outbox() {
  return await handle.db
    .select()
    .from(notificationOutbox)
    .where(eq(notificationOutbox.event, 'case_clock_overdue'))
}

async function managersNow(userIds: readonly string[]): Promise<string[]> {
  const kept: string[] = []
  for (const id of userIds) {
    if (await hasCapability(handle.db, id, 'application.manage', signal)) kept.push(id)
  }
  return kept
}

async function townCase(): Promise<CaseRef> {
  const [row] = await handle.db
    .insert(townCases)
    .values({
      number: `TC-2027-${randomUUID().slice(0, 4)}`,
      subject: 'Curative amendment petition',
      filedOn: '2027-04-01',
      lifecycleKey: 'xx.town_case_probe',
      lifecycleVersion: 1,
      state: 'open',
      stateCategory: 'open',
      createdBy: world.staff.userId,
    })
    .returning({ id: townCases.id })
  return { kind: 'town_case', id: row?.id ?? '' }
}

describe('who an overdue clock notice of another case kind goes to', () => {
  it('leaves out a manager who may not see the appeal, so no notice is dropped', async () => {
    const permit = await issuedPermitOn(handle.db, world)
    await issuanceSteps(handle.db, world).recordAppealForm(permit, '2027-04-01')
    const [appeal] = await appealCasesOf(handle.db, permit)
    await overdueClockOn({ kind: 'appeal', id: appeal?.id ?? '' })
    const queued = await outbox()
    expect(queued.length).toBeGreaterThan(0)
    expect(queued.map((r) => r.recipientUserId)).not.toContain(reviewer.userId)
    await sendQueuedNotifications(handle.db, createMemoryTransport(), signal, at('2027-04-20'))
    expect((await outbox()).map((r) => r.status)).toEqual(queued.map(() => 'sent'))
  })

  it('stops the email to a recipient who lost the manage capability after it was queued', async () => {
    await overdueClockOn(await townCase())
    expect((await outbox()).map((r) => r.recipientUserId)).toContain(reviewer.userId)
    await revoke(handle.db, 'reviewer', 'application.manage')
    await sendQueuedNotifications(handle.db, createMemoryTransport(), signal, at('2027-04-20'))
    const after = await outbox()
    expect(after.find((r) => r.recipientUserId === reviewer.userId)).toMatchObject({
      status: 'dropped',
      dropReason: 'no_access',
    })
    const kept = await managersNow(after.map((r) => r.recipientUserId ?? ''))
    expect(kept.length).toBeGreaterThan(0)
    expect(
      after.filter((r) => kept.includes(r.recipientUserId ?? '')).map((r) => r.status),
    ).toEqual(kept.map(() => 'sent'))
  })
})
