import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { env } from '@/config/env'
import type { Role } from '@/constants/roles'
import { clocks, notificationOutbox } from '@/db/schema'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { caseVisibility, viewableCasePanel } from '@/features/lifecycle/panel/viewableCasePanel'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import { noticeOverdueClocks } from '@/features/notifications/clockNotices'
import { sendQueuedNotifications } from '@/features/notifications/send'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  insertFixtureCase,
  type KindFixtureOptions,
  lifecycleKindFixture,
  PROBE_CLOCK,
} from '@/test/lifecycleKindFixtures'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (s: string) => new Date(`${s}T16:00:00Z`)

const REFUSED: readonly (readonly [CaseKind, Role])[] = [
  ['enforcement_case', 'records_custodian'],
  ['enforcement_order', 'records_custodian'],
  ['citation', 'records_custodian'],
  ['inspection', 'reviewer'],
  ['records_request', 'inspector'],
]
const KINDS = REFUSED.map(([kind]) => kind)

let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function openedCase(kind: CaseKind, options: KindFixtureOptions = {}): Promise<CaseRef> {
  const ref = await insertFixtureCase(handle.db, lifecycleKindFixture(kind, options), options)
  const staff = await staffActor(handle.db, 'staff')
  await handle.db.transaction((tx) =>
    openCase(
      tx,
      staff,
      { case: ref, onDate: '2027-01-05' as CivilDate, expectedRowVersion: 1 },
      signal,
      at('2027-01-05'),
    ),
  )
  return ref
}

describe('who sees a phase five case', () => {
  it.each(KINDS)('shows a %s to staff who work that kind', async (kind) => {
    const ref = await openedCase(kind)
    const staff = await staffActor(handle.db, 'staff')
    expect(await caseVisibility(handle.db, ref, staff, signal)).toBe('visible')
    expect(await viewableCasePanel(handle.db, ref, staff, signal)).toMatchObject({ ref })
  })

  it.each(REFUSED)('refuses a %s to a %s', async (kind, role) => {
    const ref = await openedCase(kind)
    const other = await staffActor(handle.db, role)
    expect(await caseVisibility(handle.db, ref, other, signal)).toBe('forbidden')
    expect(await viewableCasePanel(handle.db, ref, other, signal)).toBe('forbidden')
  })

  it.each(KINDS)('finds no %s that does not exist', async (kind) => {
    await openedCase(kind)
    const staff = await staffActor(handle.db, 'staff')
    const missing: CaseRef = { kind, id: randomUUID() }
    expect(await caseVisibility(handle.db, missing, staff, signal)).toBeNull()
    expect(await viewableCasePanel(handle.db, missing, staff, signal)).toBeNull()
  })
})

describe('overdue notices on a records request', () => {
  it('sends the notice to every records manager', async () => {
    const ref = await openedCase('records_request', { bound: true })
    const [clock] = await handle.db
      .select()
      .from(clocks)
      .where(
        and(
          eq(clocks.caseKind, ref.kind),
          eq(clocks.caseId, ref.id),
          eq(clocks.ruleKey, PROBE_CLOCK),
        ),
      )
    const clockId = clock?.id ?? ''
    await handle.db.update(clocks).set({ status: 'overdue' }).where(eq(clocks.id, clockId))
    await handle.db.transaction((tx) => noticeOverdueClocks(tx, [clockId], signal))
    const queued = await handle.db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.event, 'case_clock_overdue'))
    expect(queued.length).toBeGreaterThan(0)
    const mail = createMemoryTransport()
    await sendQueuedNotifications(handle.db, mail, signal, at('2027-01-20'))
    const sent = await handle.db.select().from(notificationOutbox)
    expect(sent.map((r) => r.status)).toEqual(queued.map(() => 'sent'))
    expect(sent[0]).toMatchObject({ caseKind: 'records_request', caseId: ref.id })
    expect(mail.sent).toHaveLength(queued.length)
    expect(mail.sent[0]?.text).toContain(`${env.BASE_URL}/staff/cases/records_request/${ref.id}`)
  })
})
